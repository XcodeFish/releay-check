import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { IdentityRisk, LeaderboardFamily, LeaderboardRow, ProtocolKind, RelayProbeResult, RunReport } from "./types.js";
import { relayIdPreview } from "./utils.js";

export interface RelayRecord {
  relayIdPreview: string;
  scheme?: "http" | "https";
  host: string;
  rootPath: string;
  protocol: ProtocolKind;
  firstSeenAt: string;
  latestRunId?: string;
  latestRunAt?: string;
  withdrawnAt?: string;
  withdrawReason?: string;
}

export interface RunRecord {
  id: string;
  relayIdPreview: string;
  host?: string;
  rootPath?: string;
  protocol?: ProtocolKind;
  publishMode: "private" | "public";
  suite: RunReport["suite"];
  overallScore: number;
  grade: string;
  selectedModels: string[];
  modelSummaries?: Array<{
    model: string;
    family: RunReport["models"][number]["family"];
    score: number;
    grade: string;
    identityRisk: IdentityRisk;
  }>;
  familyRows?: LeaderboardRow[];
  status: "done" | "failed" | "running";
  startedAt: string;
  finishedAt?: string;
  captchaOk: boolean;
  withdrawnAt?: string;
  withdrawReason?: string;
}

export interface LeaderboardDatabase {
  version: 2;
  updatedAt: string;
  relays: RelayRecord[];
  runs: RunRecord[];
  familyScores: LeaderboardRow[];
  relayProbes: RelayProbeResult[];
}

export interface LeaderboardStore {
  load(): Promise<LeaderboardDatabase>;
  save(database: LeaderboardDatabase): Promise<void>;
}

export const EMPTY_LEADERBOARD_DATABASE: LeaderboardDatabase = {
  version: 2,
  updatedAt: "",
  relays: [],
  runs: [],
  familyScores: [],
  relayProbes: []
};

export class JsonLeaderboardStore implements LeaderboardStore {
  constructor(private readonly storagePath: string) {}

  async load(): Promise<LeaderboardDatabase> {
    try {
      const parsed = JSON.parse(await readFile(this.storagePath, "utf8")) as Partial<LeaderboardDatabase> & {
        rows?: LeaderboardRow[];
      };
      if (parsed.version === 2) {
        return {
          version: 2,
          updatedAt: parsed.updatedAt ?? "",
          relays: parsed.relays ?? [],
          runs: parsed.runs ?? [],
          familyScores: parsed.familyScores ?? [],
          relayProbes: parsed.relayProbes ?? []
        };
      }

      return {
        version: 2,
        updatedAt: parsed.updatedAt ?? "",
        relays: [],
        runs: [],
        familyScores: parsed.rows ?? [],
        relayProbes: []
      };
    } catch {
      return {
        ...EMPTY_LEADERBOARD_DATABASE
      };
    }
  }

  async save(database: LeaderboardDatabase): Promise<void> {
    await mkdir(dirname(this.storagePath), { recursive: true });
    await writeFile(this.storagePath, `${JSON.stringify(database, null, 2)}\n`, "utf8");
  }
}

export function buildRelayRecord(report: RunReport): RelayRecord {
  const scheme = new URL(report.canonicalBaseUrl).protocol === "http:" ? "http" : "https";
  return {
    relayIdPreview: relayIdPreview(report.canonicalBaseUrl),
    scheme,
    host: report.canonicalHost,
    rootPath: report.canonicalRootPath,
    protocol: report.protocol,
    firstSeenAt: report.generatedAt,
    latestRunId: report.runId,
    latestRunAt: report.generatedAt
  };
}

export function buildRunRecord(report: RunReport): RunRecord {
  const overallScore =
    report.models.length === 0 ? 0 : Math.round(report.models.reduce((sum, model) => sum + model.overallScore, 0) / report.models.length);
  const grade = report.models[0]?.grade ?? "—";
  return {
    id: report.runId,
    relayIdPreview: relayIdPreview(report.canonicalBaseUrl),
    host: report.canonicalHost,
    rootPath: report.canonicalRootPath,
    protocol: report.protocol,
    publishMode: report.publishMode,
    suite: report.suite,
    overallScore,
    grade,
    selectedModels: report.models.map((model) => model.model),
    modelSummaries: report.models.map((model) => ({
      model: model.model,
      family: model.family,
      score: model.overallScore,
      grade: model.grade,
      identityRisk: model.identityRisk
    })),
    status: "done",
    startedAt: report.generatedAt,
    finishedAt: report.generatedAt,
    captchaOk: report.captchaVerified
  };
}

export function familyScoreKey(relayIdPreviewValue: string, family: LeaderboardFamily): string {
  return `${relayIdPreviewValue}:${family}`;
}
