import { executeRun, type RunInput } from "./app.js";
import type { LeaderboardRepository } from "./leaderboard.js";
import type { CapabilityStatus, DimensionKey, RequestEvidence, RunReport } from "./types.js";
import { createRunId, estimateSuite } from "./utils.js";

export type RunJobStatus = "queued" | "running" | "done" | "failed";

export type RunJobEvent =
  | {
      event: "queued";
      data: RunJobSnapshot;
    }
  | {
      event: "status";
      data: RunJobSnapshot;
    }
  | {
      event: "check";
      data: {
        runId: string;
        model: string;
        modelIndex: number;
        modelCount: number;
        completedChecks: number;
        totalChecks: number;
        check: RequestEvidence;
      };
    }
  | {
      event: "dim";
      data: {
        runId: string;
        model: string;
        modelIndex: number;
        modelCount: number;
        dimension: DimensionKey;
        score: number;
        status: CapabilityStatus;
        completedChecks: number;
        totalChecks: number;
      };
    }
  | {
      event: "done";
      data: {
        runId: string;
        report: RunReport;
      };
    }
  | {
      event: "error";
      data: {
        runId: string;
        message: string;
      };
    };

export interface RunJobSnapshot {
  runId: string;
  status: RunJobStatus;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  modelCount: number;
  suite: RunInput["suite"];
  publishMode: "private" | "public";
  estimatedRequests: number;
  progress: {
    completed: number;
    total: number;
    percent: number;
    current: string;
  };
  error?: string;
}

interface RunJobRecord {
  input: RunInput;
  snapshot: RunJobSnapshot;
  events: RunJobEvent[];
  report?: RunReport;
  listeners: Set<(event: RunJobEvent) => void>;
  started: boolean;
}

export interface RunJobStoreOptions {
  leaderboardRepository: LeaderboardRepository;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  retentionMs?: number;
}

function estimateRequests(suite: RunInput["suite"], modelCount: number): number {
  return estimateSuite(suite, modelCount).requests;
}

function percent(completed: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((completed / total) * 100));
}

const SOFT_PROGRESS_PHASES = [
  { percent: 6, current: "建立检测通道" },
  { percent: 14, current: "确认模型队列" },
  { percent: 24, current: "校准协议样本" },
  { percent: 38, current: "执行能力采样" },
  { percent: 54, current: "验证结构化输出" },
  { percent: 68, current: "采集稳定性信号" },
  { percent: 82, current: "归档关键证据" },
  { percent: 90, current: "汇总评估报告" }
] as const;

export class RunJobStore {
  private readonly jobs = new Map<string, RunJobRecord>();
  private readonly leaderboardRepository: LeaderboardRepository;
  private readonly fetchImpl?: typeof fetch;
  private readonly now: () => Date;
  private readonly retentionMs: number;

  constructor(options: RunJobStoreOptions) {
    this.leaderboardRepository = options.leaderboardRepository;
    this.fetchImpl = options.fetchImpl;
    this.now = options.now ?? (() => new Date());
    this.retentionMs = options.retentionMs ?? 30 * 60_000;
  }

  start(input: RunInput): RunJobSnapshot {
    this.collectExpired();
    const createdAt = this.now().toISOString();
    const runId = createRunId();
    const total = Math.max(1, input.models.length);
    const snapshot: RunJobSnapshot = {
      runId,
      status: "queued",
      createdAt,
      modelCount: input.models.length,
      suite: input.suite,
      publishMode: input.publishMode ?? "private",
      estimatedRequests: estimateRequests(input.suite, input.models.length),
      progress: {
        completed: 0,
        total,
        percent: 0,
        current: "等待开始"
      }
    };
    const record: RunJobRecord = {
      input: {
        ...input,
        runId
      },
      snapshot,
      events: [],
      listeners: new Set(),
      started: false
    };
    this.jobs.set(runId, record);
    this.emit(record, {
      event: "queued",
      data: snapshot
    });

    queueMicrotask(() => {
      void this.execute(runId);
    });

    return snapshot;
  }

  get(runId: string): RunJobSnapshot | undefined {
    return this.jobs.get(runId)?.snapshot;
  }

  getReport(runId: string): RunReport | undefined {
    return this.jobs.get(runId)?.report;
  }

  getEvents(runId: string): RunJobEvent[] {
    return this.jobs.get(runId)?.events ?? [];
  }

  subscribe(runId: string, listener: (event: RunJobEvent) => void): () => void {
    const record = this.jobs.get(runId);
    if (!record) {
      throw new Error("RUN_NOT_FOUND");
    }
    record.listeners.add(listener);
    return () => {
      record.listeners.delete(listener);
    };
  }

  private async execute(runId: string): Promise<void> {
    const record = this.jobs.get(runId);
    if (!record || record.started) {
      return;
    }
    record.started = true;
    this.update(record, {
      status: "running",
      startedAt: this.now().toISOString(),
      progress: {
        ...record.snapshot.progress,
        percent: Math.max(record.snapshot.progress.percent, SOFT_PROGRESS_PHASES[0].percent),
        current: SOFT_PROGRESS_PHASES[0].current
      }
    });

    let softPhaseIndex = 1;
    const heartbeat = setInterval(() => {
      if (record.snapshot.status !== "running") {
        return;
      }
      const phase = SOFT_PROGRESS_PHASES[Math.min(softPhaseIndex, SOFT_PROGRESS_PHASES.length - 1)];
      softPhaseIndex += 1;
      if (record.snapshot.progress.percent >= 92) {
        return;
      }
      this.update(record, {
        progress: {
          ...record.snapshot.progress,
          percent: Math.max(record.snapshot.progress.percent, phase.percent),
          current: phase.current
        }
      });
    }, 1200);

    try {
      const report = await executeRun(
        {
          ...record.input,
          onProgress: async (event) => {
            if (event.type === "model_start") {
              this.updateProgress(record, {
                completed: event.modelIndex,
                total: event.modelCount,
                current: `正在检测 ${event.model}`
              });
              return;
            }
            if (event.type === "check") {
              this.emit(record, {
                event: "check",
                data: {
                  runId: record.snapshot.runId,
                  model: event.model,
                  modelIndex: event.modelIndex,
                  modelCount: event.modelCount,
                  completedChecks: event.completedChecks,
                  totalChecks: event.totalChecks,
                  check: event.check
                }
              });
              this.updateProgress(record, {
                completed: event.completedChecks,
                total: event.totalChecks,
                current: `${event.model} · ${event.check.name}`
              });
              return;
            }
            if (event.type === "dimension") {
              this.emit(record, {
                event: "dim",
                data: {
                  runId: record.snapshot.runId,
                  model: event.model,
                  modelIndex: event.modelIndex,
                  modelCount: event.modelCount,
                  dimension: event.dimension,
                  score: event.score,
                  status: event.status,
                  completedChecks: event.completedChecks,
                  totalChecks: event.totalChecks
                }
              });
              return;
            }
            if (event.type === "model_done") {
              this.updateProgress(record, {
                completed: event.completedChecks,
                total: event.totalChecks,
                current: `${event.model} 完成 · ${event.score}`
              });
            }
          }
        },
        this.fetchImpl
      );
      record.report = report;
      record.snapshot.estimatedRequests = report.estimatedRequests;

      await this.leaderboardRepository.publish(report);
      this.update(record, {
        status: "done",
        finishedAt: this.now().toISOString(),
        progress: {
          completed: record.snapshot.progress.total,
          total: record.snapshot.progress.total,
          percent: 100,
          current: "报告已生成"
        }
      });
      this.emit(record, {
        event: "done",
        data: {
          runId: report.runId,
          report
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "运行失败";
      this.update(record, {
        status: "failed",
        finishedAt: this.now().toISOString(),
        error: message,
        progress: {
          ...record.snapshot.progress,
          percent: Math.max(record.snapshot.progress.percent, percent(record.snapshot.progress.completed, record.snapshot.progress.total)),
          current: "运行失败"
        }
      });
      this.emit(record, {
        event: "error",
        data: {
          runId: record.snapshot.runId,
          message
        }
      });
    } finally {
      clearInterval(heartbeat);
      record.input.apiKey = "";
    }
  }

  private update(record: RunJobRecord, patch: Partial<RunJobSnapshot>): void {
    record.snapshot = {
      ...record.snapshot,
      ...patch,
      progress: patch.progress ?? record.snapshot.progress
    };
    this.emit(record, {
      event: "status",
      data: record.snapshot
    });
  }

  private updateProgress(record: RunJobRecord, input: {
    completed: number;
    total: number;
    current: string;
  }): void {
    const nextPercent = percent(input.completed, input.total);
    this.update(record, {
      progress: {
        completed: input.completed,
        total: input.total,
        percent: Math.max(record.snapshot.progress.percent, nextPercent),
        current: input.current
      }
    });
  }

  private emit(record: RunJobRecord, event: RunJobEvent): void {
    record.events.push(event);
    if (record.events.length > 100) {
      record.events.splice(0, record.events.length - 100);
    }
    for (const listener of record.listeners) {
      listener(event);
    }
  }

  private collectExpired(): void {
    const cutoff = this.now().getTime() - this.retentionMs;
    for (const [runId, record] of this.jobs) {
      const finishedAt = record.snapshot.finishedAt;
      if (!finishedAt) {
        continue;
      }
      if (new Date(finishedAt).getTime() < cutoff) {
        this.jobs.delete(runId);
      }
    }
  }
}
