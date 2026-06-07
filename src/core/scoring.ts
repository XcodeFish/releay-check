import type {
  CapabilityStatus,
  DimensionKey,
  DimensionResult,
  Grade,
  IdentityRisk,
  ModelRunResult,
  RequestEvidence
} from "./types.js";
import { groupModelName, modelFamily } from "./utils.js";

const DIMENSION_META: Record<
  DimensionKey,
  {
    label: string;
    weight: number;
    summary: string;
  }
> = {
  protocol: {
    label: "协议兼容",
    weight: 0.18,
    summary: "模型目录、基础 Chat、响应结构、流式和错误体是否接近 OpenAI-compatible 行为。"
  },
  identity: {
    label: "模型声明可信度",
    weight: 0.22,
    summary: "模型名称、目录声明、名称族猜测和实测能力是否相互矛盾。"
  },
  capability: {
    label: "核心能力",
    weight: 0.18,
    summary: "基础指令、多轮上下文和普通能力探针是否稳定可用。"
  },
  structured: {
    label: "结构化与工具调用",
    weight: 0.16,
    summary: "JSON object、JSON Schema 和 tool calling 是否可用于自动化工作流。"
  },
  stability: {
    label: "稳定性 / 路由漂移",
    weight: 0.14,
    summary: "重复请求是否稳定，是否暴露偶发失败、限流或路由漂移迹象。"
  },
  performance: {
    label: "性能与用量可信度",
    weight: 0.12,
    summary: "延迟、usage 返回和 token 统计是否可信。"
  }
};

const CHECK_DIMENSIONS: Record<string, DimensionKey> = {
  models: "protocol",
  target_model: "identity",
  model_name_family: "identity",
  alias_risk: "identity",
  response_shape: "protocol",
  usage_tokens: "performance",
  basic_chat: "capability",
  streaming: "protocol",
  json_mode: "structured",
  json_schema: "structured",
  tool_calling: "structured",
  multi_turn: "capability",
  latency_profile: "performance",
  needle_context: "capability",
  coding_task: "capability",
  route_drift: "stability",
  agent_plan_json: "structured",
  shell_output_reasoning: "capability",
  patch_generation: "capability"
};

function checkDimension(check: RequestEvidence): DimensionKey {
  if (check.dimension) {
    return check.dimension;
  }
  if (check.name.startsWith("stability_")) {
    return "stability";
  }
  return CHECK_DIMENSIONS[check.name] ?? "capability";
}

function scoreFromStatus(status: CapabilityStatus, pass = 100, warn = 65, fail = 20): number {
  if (status === "pass") {
    return pass;
  }
  if (status === "warn") {
    return warn;
  }
  return fail;
}

function statusFromScore(score: number): CapabilityStatus {
  if (score >= 82) {
    return "pass";
  }
  if (score >= 55) {
    return "warn";
  }
  return "fail";
}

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

function average(values: number[], fallback = 50): number {
  if (values.length === 0) {
    return fallback;
  }
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function latencyScore(latencies: number[]): number {
  if (latencies.length === 0) {
    return 55;
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length / 2)] ?? sorted[0] ?? 0;
  if (p50 < 800) {
    return 96;
  }
  if (p50 < 1500) {
    return 88;
  }
  if (p50 < 3000) {
    return 74;
  }
  if (p50 < 6000) {
    return 58;
  }
  return 38;
}

function dimensionResult(key: DimensionKey, checks: RequestEvidence[]): DimensionResult {
  const meta = DIMENSION_META[key];
  if (checks.length === 0) {
    return {
      key,
      label: meta.label,
      score: 75,
      status: "warn",
      weight: meta.weight,
      summary: `${meta.summary} 当前套件未覆盖该维度，按证据不足处理。`,
      subChecks: checks
    };
  }

  if (key === "performance") {
    const statusScore = average(checks.map((check) => scoreFromStatus(check.status, 94, 62, 25)), 60);
    const latencies = checks.map((check) => check.latencyMs).filter((value): value is number => typeof value === "number");
    const score = Math.round(statusScore * 0.45 + latencyScore(latencies) * 0.55);
    return {
      key,
      label: meta.label,
      score,
      status: statusFromScore(score),
      weight: meta.weight,
      summary: meta.summary,
      subChecks: checks
    };
  }

  const score = average(checks.map((check) => scoreFromStatus(check.status, 100, key === "identity" ? 58 : 65, 20)), 55);
  return {
    key,
    label: meta.label,
    score,
    status: statusFromScore(score),
    weight: meta.weight,
    summary: meta.summary,
    subChecks: checks
  };
}

function identityRiskFromScores(input: {
  family: string;
  identityScore: number;
  capabilityScore: number;
  structuredScore: number;
  failures: number;
  warnings: number;
}): IdentityRisk {
  if (input.identityScore < 45 || (input.capabilityScore < 55 && input.structuredScore < 55)) {
    return "high";
  }
  if (input.family === "unknown" && input.identityScore < 75) {
    return "medium";
  }
  if (input.failures > 0 && input.identityScore < 70) {
    return "medium";
  }
  if (input.warnings > 1 && input.identityScore < 85) {
    return "medium";
  }
  return "low";
}

function verdictFor(input: {
  status: CapabilityStatus;
  overallScore: number;
  identityRisk: IdentityRisk;
  weakDimensions: DimensionResult[];
}): string {
  if (input.status === "pass" && input.identityRisk === "low") {
    return "协议、能力和稳定性证据一致，可作为常规接入候选。";
  }

  const weak = input.weakDimensions
    .slice(0, 2)
    .map((dimension) => dimension.label)
    .join("、");

  if (input.identityRisk === "high") {
    return `模型声明可信度高风险，${weak || "多项证据"}与模型名声明不一致，不建议用于生产代理链路。`;
  }

  if (input.status === "fail") {
    return `存在明显兼容性问题：${weak || "核心检查失败"}，不建议直接接入生产代理链路。`;
  }

  return `整体可用但需要关注：${weak || "部分检查有警告"}。建议先用于低风险场景并持续复测。`;
}

export function deriveModelResult(model: string, checks: RequestEvidence[]): ModelRunResult {
  const enrichedChecks = checks.map((check) => ({
    ...check,
    dimension: checkDimension(check)
  }));
  const failures = enrichedChecks.filter((check) => check.status === "fail").length;
  const warnings = enrichedChecks.filter((check) => check.status === "warn").length;
  const dimensions = (Object.keys(DIMENSION_META) as DimensionKey[]).map((key) =>
    dimensionResult(
      key,
      enrichedChecks.filter((check) => check.dimension === key)
    )
  );
  const byKey = Object.fromEntries(dimensions.map((dimension) => [dimension.key, dimension])) as Record<DimensionKey, DimensionResult>;
  const weighted = dimensions.reduce((sum, dimension) => sum + dimension.score * dimension.weight, 0);
  const hardFailureCap = failures > 0 ? 86 : 100;
  const overallScore = Math.min(Math.round(weighted), hardFailureCap);
  const overallStatus: CapabilityStatus = failures > 0 ? "fail" : warnings > 0 || overallScore < 82 ? "warn" : "pass";
  const family = modelFamily(model);
  const identityRisk = identityRiskFromScores({
    family,
    identityScore: byKey.identity.score,
    capabilityScore: byKey.capability.score,
    structuredScore: byKey.structured.score,
    failures,
    warnings
  });
  const weakDimensions = dimensions.filter((dimension) => dimension.status !== "pass").sort((a, b) => a.score - b.score);
  const agentChecks = enrichedChecks.filter((check) => ["agent_plan_json", "shell_output_reasoning", "patch_generation"].includes(check.name));
  const agentScore = agentChecks.length > 0 ? average(agentChecks.map((check) => scoreFromStatus(check.status, 100, 65, 20))) : null;

  return {
    model,
    family,
    nameFamilyGuess: groupModelName(model),
    overallStatus,
    overallScore,
    grade: gradeFromScore(overallScore),
    protocolScore: byKey.protocol.score,
    identityScore: byKey.identity.score,
    capabilityScore: byKey.capability.score,
    structuredScore: byKey.structured.score,
    latencyScore: byKey.performance.score,
    stabilityScore: byKey.stability.score,
    performanceScore: byKey.performance.score,
    agentScore,
    identityRisk,
    identityConfidence: Math.max(0, Math.min(100, Math.round(100 - byKey.identity.score / 5 + byKey.capability.score / 10))),
    verdict: verdictFor({
      status: overallStatus,
      overallScore,
      identityRisk,
      weakDimensions
    }),
    dimensions,
    checks: enrichedChecks
  };
}
