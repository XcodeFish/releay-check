export type SuiteName = "quick" | "standard" | "deep" | "agent";

export type DetectionStatus =
  | "ok"
  | "auth_error"
  | "not_found"
  | "network_error"
  | "invalid_base_url"
  | "partial_compatible";

export type ProtocolKind = "openai-compatible" | "anthropic-compatible" | "unknown";

export type CapabilityStatus = "pass" | "warn" | "fail";

export type DimensionKey =
  | "protocol"
  | "identity"
  | "capability"
  | "structured"
  | "stability"
  | "performance";

export type ModelFamily = "openai" | "claude" | "unknown";

export type LeaderboardFamily = "all" | "openai" | "claude";

export type LeaderboardSort = "leaderboard" | "latest" | "median_7d" | "trust" | "latency";

export type IdentityRisk = "low" | "medium" | "high" | "insufficient";

export type Grade = "S" | "A" | "B" | "C" | "D" | "E";

export interface ModelOption {
  id: string;
  group: "OpenAI-like" | "Claude-like" | "Unknown/custom";
  family: ModelFamily;
}

export interface DetectionEvidence {
  step: string;
  url: string;
  statusCode?: number;
  summary: string;
}

export interface DetectionResult {
  status: DetectionStatus;
  protocol: ProtocolKind;
  resolvedBaseUrl: string;
  canonicalBaseUrl: string;
  canonicalHost: string;
  canonicalRootPath: string;
  triedUrls: string[];
  supportsResponsesApi: boolean;
  models: ModelOption[];
  evidence: DetectionEvidence[];
  warning?: string;
}

export interface RunSpec {
  runId?: string;
  baseUrl: string;
  apiKey: string;
  models: string[];
  suite: SuiteName;
  publishMode?: "private" | "public";
  captchaVerified?: boolean;
}

export interface RequestEvidence {
  name: string;
  status: CapabilityStatus;
  dimension?: DimensionKey;
  latencyMs?: number;
  usageReturned?: boolean;
  summary: string;
  statusCode?: number;
  evidence?: Record<string, unknown>;
}

export interface ModelRunResult {
  model: string;
  family: ModelFamily;
  nameFamilyGuess: ModelOption["group"];
  overallStatus: CapabilityStatus;
  overallScore: number;
  grade: Grade;
  protocolScore: number;
  identityScore: number;
  capabilityScore: number;
  structuredScore: number;
  latencyScore: number;
  stabilityScore: number;
  performanceScore: number;
  agentScore: number | null;
  identityRisk: IdentityRisk;
  identityConfidence: number;
  verdict: string;
  dimensions: DimensionResult[];
  checks: RequestEvidence[];
}

export interface DimensionResult {
  key: DimensionKey;
  label: string;
  score: number;
  status: CapabilityStatus;
  weight: number;
  summary: string;
  subChecks: RequestEvidence[];
}

export interface RunReport {
  runId: string;
  provider: string;
  protocol: ProtocolKind;
  canonicalBaseUrl: string;
  canonicalHost: string;
  canonicalRootPath: string;
  suite: SuiteName;
  rubricVersion: string;
  generatedAt: string;
  estimatedRequests: number;
  estimatedDurationMinutes: string;
  estimatedTokens: string;
  publishMode: "private" | "public";
  captchaVerified: boolean;
  models: ModelRunResult[];
  detection: DetectionResult;
  leaderboardCandidate: LeaderboardCandidate | null;
}

export interface LeaderboardCandidate {
  relayIdPreview: string;
  familyScores: Array<{
    family: LeaderboardFamily;
    score: number;
    latestOverall: number;
    medianScore7d: number | null;
    trustScore: number;
    testCount: number;
    uniqueIpCount: number;
    uniqueAsnCount: number;
    coverage: string;
    sampleStatus: "valid" | "insufficient";
  }>;
}

export interface LeaderboardRow {
  relayIdPreview: string;
  latestRunId?: string;
  scheme?: "http" | "https";
  host: string;
  rootPath: string;
  protocol: ProtocolKind;
  family: LeaderboardFamily;
  leaderboardScore: number;
  latestOverall: number;
  medianScore7d: number | null;
  trustScore: number;
  testCount: number;
  uniqueIpCount: number;
  uniqueAsnCount: number;
  coverage: string;
  sampleStatus: "valid" | "insufficient" | "single_family_capped" | "withdrawn";
  coverageFamilyCount: number;
  familyBreakdown?: Partial<Record<Exclude<LeaderboardFamily, "all">, {
    score: number;
    grade: Grade | "—";
    testCount: number;
    topModels: string[];
  }>>;
  grade: Grade | "—";
  lastTestedAt: string;
  topModels: Array<{
    model: string;
    score: number;
    grade: Grade;
    identityRisk: IdentityRisk;
  }>;
  dimensionAverages: Record<DimensionKey, number>;
  latestProbe?: RelayProbeResult;
}

export interface LeaderboardFamilySummary {
  family: LeaderboardFamily;
  title: string;
  rankedCount: number;
  sampleCount: number;
}

export interface LeaderboardResponse {
  family: LeaderboardFamily;
  title: "综合榜" | "OpenAI / GPT 系" | "Claude 系";
  scorePolicy: "balanced_family_aggregation" | "independent_openai_family" | "independent_claude_family";
  rankingFormula: "latest_30_median7d_40_trust_30";
  rows: LeaderboardRow[];
  availableFamilies: LeaderboardFamilySummary[];
  availableModels: string[];
  summary: {
    rankedCount: number;
    sampleCount: number;
    averageScore: number | null;
    medianTrust: number | null;
  };
}

export interface PublicRunDetail {
  id: string;
  relayIdPreview: string;
  host?: string;
  rootPath?: string;
  protocol?: ProtocolKind;
  publishMode: "private" | "public";
  suite: SuiteName;
  overallScore: number;
  grade: string;
  selectedModels: string[];
  modelSummaries?: Array<{
    model: string;
    family: ModelFamily;
    score: number;
    grade: string;
    identityRisk: IdentityRisk;
  }>;
  status: "done" | "failed" | "running";
  startedAt: string;
  finishedAt?: string;
  withdrawnAt?: string;
  withdrawReason?: string;
}

export interface RelayProbeResult {
  id: string;
  relayIdPreview: string;
  probedAt: string;
  probeNode: "local";
  target: string;
  ok: boolean;
  ip?: string;
  httpStatus?: number;
  dnsMs?: number;
  tcpMs?: number;
  tlsMs?: number;
  ttfbMs?: number;
  totalMs?: number;
  attempts: number;
  error?: string;
}

export interface OfficialProviderStatus {
  provider: "OpenAI" | "Claude" | "Gemini";
  state: "normal" | "degraded" | "incident";
  uptime30d: string;
  baselineLatencyMs: number;
  incidents30d: number;
  updatedAt: string;
  components: Array<{
    name: string;
    status: "normal" | "degraded" | "incident";
  }>;
  events: Array<{
    date: string;
    title: string;
    status: "resolved" | "monitoring" | "investigating";
  }>;
}
