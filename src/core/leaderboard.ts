import type {
  DimensionKey,
  Grade,
  LeaderboardFamily,
  LeaderboardResponse,
  LeaderboardRow,
  LeaderboardSort,
  PublicRunDetail,
  RelayProbeResult,
  RunReport
} from "./types.js";
import { isLocalRelayHost, relayIdPreview } from "./utils.js";
import {
  buildRelayRecord,
  buildRunRecord,
  familyScoreKey,
  JsonLeaderboardStore,
  type LeaderboardDatabase,
  type LeaderboardStore,
  type RelayRecord,
  type RunRecord
} from "./leaderboardStore.js";

export interface LeaderboardRepositoryOptions {
  storagePath?: string;
  store?: LeaderboardStore;
}

const DEFAULT_STORAGE_PATH = ".relay-check/leaderboard.json";
const DIMENSION_KEYS: DimensionKey[] = ["protocol", "identity", "capability", "structured", "stability", "performance"];
const LEADERBOARD_FAMILIES: LeaderboardFamily[] = ["all", "openai", "claude"];

const FAMILY_META: Record<LeaderboardFamily, {
  title: LeaderboardResponse["title"];
  scorePolicy: LeaderboardResponse["scorePolicy"];
}> = {
  all: {
    title: "综合榜",
    scorePolicy: "balanced_family_aggregation"
  },
  openai: {
    title: "OpenAI / GPT 系",
    scorePolicy: "independent_openai_family"
  },
  claude: {
    title: "Claude 系",
    scorePolicy: "independent_claude_family"
  }
};

function gradeFromScore(score: number): Grade {
  if (score >= 92) {
    return "S";
  }
  if (score >= 82) {
    return "A";
  }
  if (score >= 72) {
    return "B";
  }
  if (score >= 60) {
    return "C";
  }
  if (score >= 45) {
    return "D";
  }
  return "E";
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function averageDimensions(rows: LeaderboardRow[]): Record<DimensionKey, number> {
  return Object.fromEntries(
    DIMENSION_KEYS.map((key) => [key, average(rows.map((row) => row.dimensionAverages[key]))])
  ) as Record<DimensionKey, number>;
}

function sampleStatusFor(input: {
  modelCount: number;
  testCount: number;
  uniqueIpCount: number;
  uniqueAsnCount: number;
  trustScore: number;
}): "valid" | "insufficient" {
  return input.testCount >= 5 && input.uniqueIpCount >= 3 && input.uniqueAsnCount >= 2 && input.trustScore >= 50 && input.modelCount > 0
    ? "valid"
    : "insufficient";
}

function leaderboardScoreFromParts(input: { latestOverall: number; medianScore7d: number; trustScore: number }): number {
  return Math.round(input.latestOverall * 0.3 + input.medianScore7d * 0.4 + input.trustScore * 0.3);
}

function dimensionsForModels(models: RunReport["models"]): Record<DimensionKey, number> {
  return Object.fromEntries(
    DIMENSION_KEYS.map((key) => [
      key,
      average(
        models
          .map((model) => model.dimensions.find((dimension) => dimension.key === key)?.score)
          .filter((value): value is number => typeof value === "number")
      )
    ])
  ) as Record<DimensionKey, number>;
}

function buildFamilyRow(report: RunReport, family: Exclude<LeaderboardFamily, "all">): LeaderboardRow | null {
  const models = report.models.filter((model) => model.family === family);
  if (models.length === 0) {
    return null;
  }

  const score = average(models.map((model) => model.overallScore));
  const scheme = new URL(report.canonicalBaseUrl).protocol === "http:" ? "http" : "https";
  const trustScore = Math.min(75, 38 + models.length * 10 + Math.round(score / 5));
  const sampleStatus = sampleStatusFor({
    modelCount: models.length,
    testCount: 1,
    uniqueIpCount: 1,
    uniqueAsnCount: 1,
    trustScore
  });
  return {
    relayIdPreview: relayIdPreview(report.canonicalBaseUrl),
    latestRunId: report.runId,
    scheme,
    host: report.canonicalHost,
    rootPath: report.canonicalRootPath,
    protocol: report.protocol,
    family,
    leaderboardScore: score,
    latestOverall: score,
    medianScore7d: null,
    trustScore,
    testCount: 1,
    uniqueIpCount: 1,
    uniqueAsnCount: 1,
    coverage: `${models.length} model(s)`,
    sampleStatus,
    coverageFamilyCount: 1,
    grade: gradeFromScore(score),
    lastTestedAt: report.generatedAt,
    topModels: models.slice(0, 4).map((model) => ({
      model: model.model,
      score: model.overallScore,
      grade: model.grade,
      identityRisk: model.identityRisk
    })),
    dimensionAverages: dimensionsForModels(models)
  };
}

function aggregateFamilyRunRows(runRows: LeaderboardRow[]): { row: LeaderboardRow; runIds: Set<string> } | null {
  if (runRows.length === 0) {
    return null;
  }
  const sortedRows = [...runRows].sort((left, right) => right.lastTestedAt.localeCompare(left.lastTestedAt));
  const latest = sortedRows[0]!;
  const runIds = new Set(runRows.map((row) => row.latestRunId).filter((id): id is string => Boolean(id)));
  const testCount = runIds.size || runRows.length;
  const modelMap = new Map<string, LeaderboardRow["topModels"][number]>();
  for (const row of sortedRows) {
    for (const model of row.topModels) {
      const existing = modelMap.get(model.model);
      if (!existing || model.score > existing.score) {
        modelMap.set(model.model, model);
      }
    }
  }
  const topModels = [...modelMap.values()].sort((left, right) => right.score - left.score).slice(0, 4);
  const medianScore7d = median(runRows.map((row) => row.latestOverall)) ?? latest.latestOverall;
  const trustScore = Math.min(95, average(runRows.map((row) => row.trustScore)) + Math.min(20, Math.max(0, testCount - 1) * 3));
  const sampleStatus = sampleStatusFor({
    modelCount: modelMap.size,
    testCount,
    // v4.1 JSON store cannot reliably know client IP/ASN yet. Keep these
    // conservative so the UI can show observation rows without over-granting.
    uniqueIpCount: 1,
    uniqueAsnCount: 1,
    trustScore
  });
  const leaderboardScore = leaderboardScoreFromParts({
    latestOverall: latest.latestOverall,
    medianScore7d,
    trustScore
  });

  return {
    row: {
      ...latest,
      leaderboardScore,
      latestOverall: latest.latestOverall,
      medianScore7d,
      trustScore,
      testCount,
      uniqueIpCount: 1,
      uniqueAsnCount: 1,
      coverage: `${modelMap.size} model(s)`,
      sampleStatus,
      coverageFamilyCount: 1,
      grade: gradeFromScore(leaderboardScore),
      topModels,
      dimensionAverages: averageDimensions(runRows)
    },
    runIds
  };
}

function buildAllRow(aggregates: Array<{ row: LeaderboardRow; runIds: Set<string> }>): LeaderboardRow | null {
  const familyRows = aggregates.filter((item) => item.row.family === "openai" || item.row.family === "claude");
  if (familyRows.length === 0) {
    return null;
  }

  const rows = familyRows.map((item) => item.row);
  const first = rows[0]!;
  const scoreAverage = average(rows.map((row) => row.leaderboardScore));
  const coveragePenalty = familyRows.length === 1 ? 0.92 : 1;
  const score = Math.round(scoreAverage * coveragePenalty);
  const latestOverall = average(rows.map((row) => row.latestOverall));
  const medianScore7d = average(rows.map((row) => row.medianScore7d ?? row.latestOverall));
  const trustScore = rows.length === 1 ? Math.min(75, first.trustScore) : average(rows.map((row) => row.trustScore));
  const sampleStatus = rows.length === 1
    ? first.sampleStatus === "valid"
      ? "single_family_capped"
      : "insufficient"
    : rows.every((row) => row.sampleStatus === "valid")
      ? "valid"
      : "insufficient";
  const lastTestedAt = rows
    .map((row) => row.lastTestedAt)
    .sort()
    .at(-1)!;
  const latestRunId = rows
    .slice()
    .sort((left, right) => right.lastTestedAt.localeCompare(left.lastTestedAt))[0]?.latestRunId;
  const familyBreakdown = Object.fromEntries(
    rows.map((row) => [
      row.family,
      {
        score: row.leaderboardScore,
        grade: row.grade,
        testCount: row.testCount,
        topModels: row.topModels.map((model) => model.model)
      }
    ])
  ) as LeaderboardRow["familyBreakdown"];
  const uniqueRunIds = new Set(familyRows.flatMap((item) => [...item.runIds]));

  return {
    relayIdPreview: first.relayIdPreview,
    latestRunId,
    scheme: first.scheme,
    host: first.host,
    rootPath: first.rootPath,
    protocol: first.protocol,
    family: "all",
    leaderboardScore: score,
    latestOverall,
    medianScore7d,
    trustScore,
    testCount: uniqueRunIds.size || rows.reduce((sum, row) => sum + row.testCount, 0),
    uniqueIpCount: Math.max(...rows.map((row) => row.uniqueIpCount)),
    uniqueAsnCount: Math.max(...rows.map((row) => row.uniqueAsnCount)),
    coverage: rows.map((row) => row.family).join(" + "),
    sampleStatus,
    coverageFamilyCount: rows.length,
    familyBreakdown,
    grade: sampleStatus === "single_family_capped" ? gradeFromScore(Math.min(score, 82)) : gradeFromScore(score),
    lastTestedAt,
    topModels: rows.flatMap((row) => row.topModels).slice(0, 4),
    dimensionAverages: averageDimensions(rows)
  };
}

function normalizeFamily(input: string | null | undefined): LeaderboardFamily {
  if (input === "openai" || input === "claude") {
    return input;
  }
  return "all";
}

function normalizeSort(input: string | null | undefined): LeaderboardSort {
  if (input === "latest" || input === "median_7d" || input === "trust" || input === "latency") {
    return input;
  }
  return "leaderboard";
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function rowSortValue(row: LeaderboardRow, sort: LeaderboardSort): number {
  if (sort === "latest") {
    return row.latestOverall;
  }
  if (sort === "median_7d") {
    return row.medianScore7d ?? row.latestOverall;
  }
  if (sort === "trust") {
    return row.trustScore;
  }
  if (sort === "latency") {
    return row.latestProbe?.totalMs ?? Number.POSITIVE_INFINITY;
  }
  return row.leaderboardScore;
}

function compareRows(sort: LeaderboardSort): (left: LeaderboardRow, right: LeaderboardRow) => number {
  return (left, right) => {
    if (left.sampleStatus !== right.sampleStatus) {
      return left.sampleStatus === "insufficient" ? 1 : -1;
    }
    if (sort === "latency") {
      return rowSortValue(left, sort) - rowSortValue(right, sort);
    }
    return rowSortValue(right, sort) - rowSortValue(left, sort);
  };
}

function rowMatchesModel(row: LeaderboardRow, model: string | null | undefined): boolean {
  const normalized = model?.trim();
  if (!normalized) {
    return true;
  }
  return row.topModels.some((item) => item.model === normalized);
}

function rowMatchesQuery(row: LeaderboardRow, query: string | null | undefined): boolean {
  const normalized = query?.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  const familyBreakdown = row.familyBreakdown
    ? Object.values(row.familyBreakdown).flatMap((item) => item?.topModels ?? [])
    : [];
  const haystack = [
    row.host,
    row.rootPath,
    row.coverage,
    row.protocol,
    ...row.topModels.map((model) => model.model),
    ...familyBreakdown
  ].join(" ").toLowerCase();
  return haystack.includes(normalized);
}

function rowIsPublicRelay(row: LeaderboardRow): boolean {
  return !isLocalRelayHost(row.host);
}

function relayIsPublic(relay: RelayRecord | undefined): relay is RelayRecord {
  return Boolean(relay && !isLocalRelayHost(relay.host));
}

function runIsPublicRelay(run: RunRecord): boolean {
  return !isLocalRelayHost(run.host);
}

function isDefaultVisible(row: LeaderboardRow): boolean {
  return row.sampleStatus === "valid" || row.sampleStatus === "single_family_capped";
}

export class LeaderboardRepository {
  private readonly store: LeaderboardStore;
  private readonly latestRows = new Map<string, LeaderboardRow>();
  private readonly relays = new Map<string, RelayRecord>();
  private readonly runs = new Map<string, RunRecord>();
  private readonly relayProbes = new Map<string, RelayProbeResult[]>();
  private loaded = false;

  constructor(options: LeaderboardRepositoryOptions = {}) {
    this.store = options.store ?? new JsonLeaderboardStore(options.storagePath ?? DEFAULT_STORAGE_PATH);
  }

  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;

    const database = await this.store.load();
    this.latestRows.clear();
    this.relays.clear();
    this.runs.clear();
    this.relayProbes.clear();
    for (const row of database.familyScores) {
      this.latestRows.set(this.rowKey(row.relayIdPreview, row.family), row);
    }
    for (const relay of database.relays) {
      this.relays.set(relay.relayIdPreview, relay);
    }
    for (const run of database.runs) {
      this.runs.set(run.id, run);
    }
    for (const probe of database.relayProbes) {
      const existing = this.relayProbes.get(probe.relayIdPreview) ?? [];
      existing.push(probe);
      this.relayProbes.set(probe.relayIdPreview, existing);
    }
    const recomputableRelayIds = new Set(
      [...this.runs.values()].filter((run) => (run.familyRows?.length ?? 0) > 0).map((run) => run.relayIdPreview)
    );
    for (const relayId of recomputableRelayIds) {
      this.recomputeRelayRows(relayId);
    }
  }

  async publish(report: RunReport): Promise<void> {
    await this.load();
    if (report.publishMode !== "public" || isLocalRelayHost(report.canonicalHost)) {
      return;
    }

    const relayId = relayIdPreview(report.canonicalBaseUrl);
    this.upsertRelay(buildRelayRecord(report));
    const familyRows: LeaderboardRow[] = [];
    for (const family of ["openai", "claude"] as const) {
      const row = buildFamilyRow(report, family);
      if (!row) {
        continue;
      }
      familyRows.push(row);
    }
    this.runs.set(report.runId, {
      ...buildRunRecord(report),
      familyRows
    });
    this.recomputeRelayRows(relayId);

    await this.save();
  }

  async list(input: {
    family?: string | null;
    includeInsufficient?: boolean;
    query?: string;
    model?: string | null;
    sort?: string | null;
  } = {}): Promise<LeaderboardRow[]> {
    return (await this.query(input)).rows;
  }

  async query(input: {
    family?: string | null;
    includeInsufficient?: boolean;
    query?: string;
    model?: string | null;
    sort?: string | null;
  } = {}): Promise<LeaderboardResponse> {
    await this.load();
    const family = normalizeFamily(input.family);
    const sort = normalizeSort(input.sort);
    const familyRows = [...this.latestRows.values()]
      .filter((row) => row.family === family && rowIsPublicRelay(row))
      .map((row) => this.withLatestProbe(row));
    const matchingRows = familyRows
      .filter((row) => rowMatchesModel(row, input.model))
      .filter((row) => rowMatchesQuery(row, input.query))
      .sort(compareRows(sort));
    const defaultRows = matchingRows.filter(isDefaultVisible);
    const rows = input.includeInsufficient
      ? matchingRows
      : defaultRows.length
        ? defaultRows
        : matchingRows.filter((row) => row.sampleStatus === "insufficient");

    const meta = FAMILY_META[family];
    return {
      family,
      title: meta.title,
      scorePolicy: meta.scorePolicy,
      rankingFormula: "latest_30_median7d_40_trust_30",
      rows,
      availableFamilies: LEADERBOARD_FAMILIES.map((item) => {
        const allRows = [...this.latestRows.values()].filter((row) => row.family === item && rowIsPublicRelay(row));
        return {
          family: item,
          title: FAMILY_META[item].title,
          rankedCount: allRows.filter(isDefaultVisible).length,
          sampleCount: allRows.length
        };
      }),
      availableModels: [...new Set(familyRows.flatMap((row) => row.topModels.map((model) => model.model)))].sort(),
      summary: {
        rankedCount: rows.filter(isDefaultVisible).length,
        sampleCount: rows.length,
        averageScore: rows.length ? average(rows.map((row) => row.leaderboardScore)) : null,
        medianTrust: median(rows.map((row) => row.trustScore))
      }
    };
  }

  async clear(): Promise<void> {
    this.latestRows.clear();
    this.relays.clear();
    this.runs.clear();
    this.relayProbes.clear();
    this.loaded = true;
    await this.save();
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    await this.load();
    return this.runs.get(runId) ?? null;
  }

  async publicRunDetail(runId: string): Promise<PublicRunDetail | null> {
    const run = await this.getRun(runId);
    if (!run || run.publishMode !== "public" || !runIsPublicRelay(run)) {
      return null;
    }
    return {
      id: run.id,
      relayIdPreview: run.relayIdPreview,
      host: run.host,
      rootPath: run.rootPath,
      protocol: run.protocol,
      publishMode: run.publishMode,
      suite: run.suite,
      overallScore: run.overallScore,
      grade: run.grade,
      selectedModels: run.selectedModels,
      modelSummaries: run.modelSummaries,
      status: run.status,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      withdrawnAt: run.withdrawnAt,
      withdrawReason: run.withdrawReason
    };
  }

  async withdrawRun(runId: string, reason = "user_requested"): Promise<RunRecord | null> {
    await this.load();
    const run = this.runs.get(runId);
    if (!run) {
      return null;
    }
    const withdrawnAt = new Date().toISOString();
    const next: RunRecord = {
      ...run,
      withdrawnAt,
      withdrawReason: reason
    };
    this.runs.set(runId, next);
    this.recomputeRelayRows(run.relayIdPreview);
    await this.save();
    return next;
  }

  async withdrawRelay(relayIdPreviewValue: string, reason = "user_requested"): Promise<RelayRecord | null> {
    await this.load();
    const relay = this.relays.get(relayIdPreviewValue);
    if (!relay) {
      return null;
    }
    const withdrawnAt = new Date().toISOString();
    const next = {
      ...relay,
      withdrawnAt,
      withdrawReason: reason
    };
    this.relays.set(relayIdPreviewValue, next);
    for (const family of LEADERBOARD_FAMILIES) {
      this.latestRows.delete(this.rowKey(relayIdPreviewValue, family));
    }
    await this.save();
    return next;
  }

  async records(): Promise<{
    relays: RelayRecord[];
    runs: RunRecord[];
    familyScores: LeaderboardRow[];
    relayProbes: RelayProbeResult[];
  }> {
    await this.load();
    return {
      relays: [...this.relays.values()],
      runs: [...this.runs.values()],
      familyScores: [...this.latestRows.values()],
      relayProbes: [...this.relayProbes.values()].flat()
    };
  }

  async probeTarget(relayIdPreviewValue: string): Promise<{ relayIdPreview: string; target: string } | null> {
    await this.load();
    const relay = this.relays.get(relayIdPreviewValue);
    if (!relayIsPublic(relay) || relay.withdrawnAt) {
      return null;
    }
    const scheme = relay.scheme ?? "https";
    const rootPath = relay.rootPath ? relay.rootPath.replace(/\/$/, "") : "";
    return {
      relayIdPreview: relay.relayIdPreview,
      target: `${scheme}://${relay.host}${rootPath}/models`
    };
  }

  async addProbe(probe: RelayProbeResult): Promise<void> {
    await this.load();
    const relay = this.relays.get(probe.relayIdPreview);
    if (!relayIsPublic(relay)) {
      return;
    }
    const existing = this.relayProbes.get(probe.relayIdPreview) ?? [];
    this.relayProbes.set(probe.relayIdPreview, [probe, ...existing].slice(0, 40));
    await this.save();
  }

  async listProbes(relayIdPreviewValue: string, limit = 20): Promise<RelayProbeResult[]> {
    await this.load();
    const relay = this.relays.get(relayIdPreviewValue);
    if (!relayIsPublic(relay)) {
      return [];
    }
    return [...(this.relayProbes.get(relayIdPreviewValue) ?? [])]
      .sort((left, right) => right.probedAt.localeCompare(left.probedAt))
      .slice(0, Math.max(1, Math.min(100, limit)));
  }

  private async save(): Promise<void> {
    const database: LeaderboardDatabase = {
      version: 2,
      updatedAt: new Date().toISOString(),
      relays: [...this.relays.values()],
      runs: [...this.runs.values()],
      familyScores: [...this.latestRows.values()],
      relayProbes: [...this.relayProbes.values()].flat()
    };
    await this.store.save(database);
  }

  private rowKey(relayIdPreviewValue: string, family: LeaderboardFamily): string {
    return familyScoreKey(relayIdPreviewValue, family);
  }

  private withLatestProbe(row: LeaderboardRow): LeaderboardRow {
    const latestProbe = [...(this.relayProbes.get(row.relayIdPreview) ?? [])]
      .sort((left, right) => right.probedAt.localeCompare(left.probedAt))[0];
    const grade = row.grade === "—"
      ? gradeFromScore(row.sampleStatus === "single_family_capped" ? Math.min(row.leaderboardScore, 82) : row.leaderboardScore)
      : row.grade;
    return {
      ...row,
      grade,
      ...(latestProbe ? { latestProbe } : {})
    };
  }

  private upsertRelay(next: RelayRecord): void {
    const existing = this.relays.get(next.relayIdPreview);
    this.relays.set(next.relayIdPreview, {
      ...next,
      firstSeenAt: existing?.firstSeenAt ?? next.firstSeenAt,
      withdrawnAt: existing?.withdrawnAt,
      withdrawReason: existing?.withdrawReason
    });
  }

  private recomputeRelayRows(relayIdPreviewValue: string): void {
    for (const family of LEADERBOARD_FAMILIES) {
      this.latestRows.delete(this.rowKey(relayIdPreviewValue, family));
    }

    const relay = this.relays.get(relayIdPreviewValue);
    if (relay?.withdrawnAt) {
      return;
    }

    const relayRuns = [...this.runs.values()].filter((run) => run.relayIdPreview === relayIdPreviewValue && run.publishMode === "public" && !run.withdrawnAt);
    const aggregates = (["openai", "claude"] as const)
      .map((family) =>
        aggregateFamilyRunRows(
          relayRuns
            .map((run) => run.familyRows?.find((row) => row.family === family))
            .filter((row): row is LeaderboardRow => Boolean(row))
        )
      )
      .filter((aggregate): aggregate is { row: LeaderboardRow; runIds: Set<string> } => Boolean(aggregate));

    for (const aggregate of aggregates) {
      this.latestRows.set(this.rowKey(relayIdPreviewValue, aggregate.row.family), aggregate.row);
    }
    const allRow = buildAllRow(aggregates);
    if (allRow) {
      this.latestRows.set(this.rowKey(relayIdPreviewValue, "all"), allRow);
    }
  }
}

export const defaultLeaderboardRepository = new LeaderboardRepository();

export async function publishReportToLeaderboard(report: RunReport, repository = defaultLeaderboardRepository): Promise<void> {
  await repository.publish(report);
}

export async function listLeaderboardRows(
  family: LeaderboardFamily = "all",
  includeInsufficient = false,
  repository = defaultLeaderboardRepository
): Promise<LeaderboardRow[]> {
  return repository.list({
    family,
    includeInsufficient
  });
}
