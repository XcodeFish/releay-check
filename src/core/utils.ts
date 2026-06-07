import { createHmac, randomUUID } from "node:crypto";

import type { ModelFamily, ModelOption, SuiteName } from "./types.js";

const CLAUDE_PREFIXES = ["claude", "anthropic"];
const OPENAI_PREFIXES = ["gpt", "o1", "o3", "o4", "chatgpt"];

export const SUITE_DEFINITIONS: Record<
  SuiteName,
  {
    label: string;
    description: string;
    requestsPerModel: number;
    inputTokensPerModel: number;
    outputTokensPerModel: number;
    durationMinutes: string;
    progressChecksPerModel: number;
  }
> = {
  quick: {
    label: "Quick",
    description: "低成本，协议 + 基础能力 + 速度",
    requestsPerModel: 22,
    inputTokensPerModel: 4500,
    outputTokensPerModel: 1800,
    durationMinutes: "1-2",
    progressChecksPerModel: 12
  },
  standard: {
    label: "Standard",
    description: "推荐，协议 + streaming + tool + JSON + 稳定性",
    requestsPerModel: 35,
    inputTokensPerModel: 9000,
    outputTokensPerModel: 3600,
    durationMinutes: "5-10",
    progressChecksPerModel: 24
  },
  deep: {
    label: "Deep",
    description: "长上下文 + 多轮 + 重复稳定性 + coding",
    requestsPerModel: 62,
    inputTokensPerModel: 22000,
    outputTokensPerModel: 9000,
    durationMinutes: "10-20",
    progressChecksPerModel: 42
  },
  agent: {
    label: "Agent",
    description: "Codex / Claude Code smoke test",
    requestsPerModel: 28,
    inputTokensPerModel: 12000,
    outputTokensPerModel: 5200,
    durationMinutes: "4-8",
    progressChecksPerModel: 20
  }
};

export function isSuiteName(value: unknown): value is SuiteName {
  return typeof value === "string" && value in SUITE_DEFINITIONS;
}

export function normalizeBaseUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("base_url 不能为空");
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("base_url 不是合法 URL");
  }

  if (url.pathname === "/") {
    url.pathname = "";
  } else if (url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1);
  }

  return url.toString().replace(/\/$/, "");
}

export function canonicalizeResolvedBaseUrl(input: string): {
  canonicalBaseUrl: string;
  canonicalHost: string;
  canonicalRootPath: string;
} {
  const normalized = normalizeBaseUrl(input);
  const url = new URL(normalized);
  url.hash = "";
  url.search = "";
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
    url.port = "";
  }

  const canonicalBaseUrl = url.toString().replace(/\/$/, "");
  const canonicalRootPath = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");

  return {
    canonicalBaseUrl,
    canonicalHost: url.host,
    canonicalRootPath
  };
}

export function relayIdPreview(canonicalBaseUrl: string, secret = "relay-check-local-preview"): string {
  return createHmac("sha256", secret).update(canonicalBaseUrl).digest("hex").slice(0, 16);
}

export function isLocalRelayHost(host: string | null | undefined): boolean {
  const value = host?.trim().toLowerCase();
  if (!value) {
    return false;
  }

  let hostname = value;
  if (value.startsWith("[")) {
    hostname = value.slice(1, value.indexOf("]") > 0 ? value.indexOf("]") : undefined);
  } else {
    hostname = value.split(":")[0] ?? value;
  }

  return (
    hostname === "localhost" ||
    hostname === "localhost." ||
    hostname === "0.0.0.0" ||
    hostname === "::1" ||
    hostname === "127.0.0.1" ||
    hostname.startsWith("127.")
  );
}

export function candidateBaseUrls(baseUrl: string): string[] {
  const normalized = normalizeBaseUrl(baseUrl);
  if (normalized.endsWith("/v1")) {
    return [normalized];
  }

  return [normalized, `${normalized}/v1`];
}

export function maskApiKey(apiKey: string): string {
  if (!apiKey) {
    return "";
  }
  if (apiKey.length <= 6) {
    return `${apiKey[0] ?? "*"}***`;
  }

  return `${apiKey.slice(0, 3)}***${apiKey.slice(-2)}`;
}

export function groupModelName(modelId: string): ModelOption["group"] {
  const lower = modelId.toLowerCase();
  if (OPENAI_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return "OpenAI-like";
  }
  if (CLAUDE_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return "Claude-like";
  }

  return "Unknown/custom";
}

export function modelFamily(modelId: string): ModelFamily {
  const group = groupModelName(modelId);
  if (group === "OpenAI-like") {
    return "openai";
  }
  if (group === "Claude-like") {
    return "claude";
  }
  return "unknown";
}

export function toModelOptions(modelIds: string[]): ModelOption[] {
  return [...new Set(modelIds.map((model) => model.trim()).filter(Boolean))].map((id) => ({
    id,
    group: groupModelName(id),
    family: modelFamily(id)
  }));
}

export function estimateSuite(suite: SuiteName, modelCount: number): {
  requests: number;
  durationMinutes: string;
  tokenEstimate: string;
} {
  const definition = SUITE_DEFINITIONS[suite];

  return {
    requests: modelCount * definition.requestsPerModel,
    durationMinutes: modelCount === 0 ? "0" : definition.durationMinutes,
    tokenEstimate: `~${modelCount * definition.inputTokensPerModel} 输入 / ~${modelCount * definition.outputTokensPerModel} 输出`
  };
}

export function createRunId(): string {
  return `run_${randomUUID()}`;
}

export function clipText(value: string, max = 180): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max - 1)}...`;
}
