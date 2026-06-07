import type { DetectionResult } from "./types.js";
import { candidateBaseUrls, canonicalizeResolvedBaseUrl, toModelOptions } from "./utils.js";
import { AnthropicCompatibleClient } from "../protocol/anthropic.js";
import { OpenAICompatibleClient } from "../protocol/openai.js";

function classifyStatus(statusCode?: number): DetectionResult["status"] {
  if (statusCode === 401 || statusCode === 403) {
    return "auth_error";
  }
  if (statusCode === 404) {
    return "not_found";
  }
  return "partial_compatible";
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function extractModelIds(payload: unknown): string[] {
  const candidates: unknown[] = [];

  if (Array.isArray(payload)) {
    candidates.push(...payload);
  } else if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    candidates.push(...asArray(record.data));
    candidates.push(...asArray(record.models));
    candidates.push(...asArray(record.result));

    if (record.data && typeof record.data === "object" && !Array.isArray(record.data)) {
      const nested = record.data as Record<string, unknown>;
      candidates.push(...asArray(nested.data));
      candidates.push(...asArray(nested.models));
      candidates.push(...asArray(nested.result));
    }
  }

  const ids = candidates
    .map((entry) => {
      if (typeof entry === "string") {
        return entry;
      }
      if (entry && typeof entry === "object") {
        const record = entry as Record<string, unknown>;
        if (typeof record.id === "string") {
          return record.id;
        }
        if (typeof record.model === "string") {
          return record.model;
        }
        if (typeof record.name === "string") {
          return record.name;
        }
      }
      return "";
    })
    .filter(Boolean);

  return [...new Set(ids)];
}

export async function detectRelayEndpoint(input: {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<DetectionResult> {
  const triedUrls = candidateBaseUrls(input.baseUrl);
  const evidence: DetectionResult["evidence"] = [];
  const candidates: Array<{ result: DetectionResult; score: number }> = [];
  let sawAuthError = false;

  for (const url of triedUrls) {
    const client = new OpenAICompatibleClient({
      baseUrl: url,
      apiKey: input.apiKey,
      fetchImpl: input.fetchImpl
    });

    try {
      const modelsResponse = await client.listModels();
      const modelIds = modelsResponse.ok ? extractModelIds(modelsResponse.data) : [];
      evidence.push({
        step: "models",
        url: `${url}/models`,
        statusCode: modelsResponse.status,
        summary: modelsResponse.ok
          ? modelIds.length > 0
            ? `models endpoint responded (${modelIds.length} models recognized)`
            : "models endpoint responded but no recognizable model ids found"
          : modelsResponse.text ?? "models endpoint failed"
      });

      const probeModel = modelIds[0] ?? "gpt-4.1-mini";
      const chatResponse = await client.createChatCompletion({
        model: probeModel,
        messages: [{ role: "user", content: "Reply with OK" }]
      });
      evidence.push({
        step: "chat_completions",
        url: `${url}/chat/completions`,
        statusCode: chatResponse.status,
        summary: chatResponse.ok ? "chat completions responded" : chatResponse.text ?? "chat completions failed"
      });

      if (chatResponse.ok) {
        const responsesProbe = await client.probeResponsesApi();
        evidence.push({
          step: "responses_probe",
          url: `${url}/responses`,
          statusCode: responsesProbe.status,
          summary: responsesProbe.ok ? "responses endpoint responded" : responsesProbe.text ?? "responses endpoint unavailable"
        });

        const canonical = canonicalizeResolvedBaseUrl(url);
        const result: DetectionResult = {
          status: modelsResponse.ok && modelIds.length > 0 ? "ok" : "partial_compatible",
          protocol: "openai-compatible",
          resolvedBaseUrl: url,
          ...canonical,
          triedUrls,
          supportsResponsesApi: responsesProbe.ok,
          models: toModelOptions(modelIds),
          evidence,
          warning:
            modelsResponse.ok && modelIds.length > 0
              ? undefined
              : modelsResponse.ok
                ? "models endpoint 返回 200，但没有识别出可用模型名。"
                : "models endpoint 不可用，可能需要手动输入模型名。"
        };
        const score =
          100 +
          (modelIds.length > 0 ? 60 : modelsResponse.ok ? 10 : 0) +
          (responsesProbe.ok ? 5 : 0) +
          (url.endsWith("/v1") ? 3 : 0);
        candidates.push({ result, score });
        continue;
      }

      if (chatResponse.status === 401 || chatResponse.status === 403) {
        sawAuthError = true;
      }

      const anthropicClient = new AnthropicCompatibleClient({
        baseUrl: url,
        apiKey: input.apiKey,
        fetchImpl: input.fetchImpl
      });
      const anthropicModelsResponse = await anthropicClient.listModels();
      const anthropicModelIds = anthropicModelsResponse.ok ? extractModelIds(anthropicModelsResponse.data) : [];
      evidence.push({
        step: "anthropic_models",
        url: `${url}/models`,
        statusCode: anthropicModelsResponse.status,
        summary: anthropicModelsResponse.ok
          ? anthropicModelIds.length > 0
            ? `Anthropic models endpoint responded (${anthropicModelIds.length} models recognized)`
            : "Anthropic models endpoint responded but no recognizable model ids found"
          : anthropicModelsResponse.text ?? "Anthropic models endpoint failed"
      });

      const anthropicProbeModel = anthropicModelIds[0] ?? "claude-3-5-sonnet-latest";
      const anthropicMessage = await anthropicClient.createMessage(anthropicProbeModel);
      evidence.push({
        step: "anthropic_messages",
        url: `${url}/messages`,
        statusCode: anthropicMessage.status,
        summary: anthropicMessage.ok ? "Anthropic messages endpoint responded" : anthropicMessage.text ?? "Anthropic messages endpoint failed"
      });

      if (anthropicMessage.status === 401 || anthropicMessage.status === 403) {
        sawAuthError = true;
      }

      if (anthropicMessage.ok) {
        const anthropicStream = await anthropicClient.createStreamingMessage(anthropicProbeModel);
        evidence.push({
          step: "anthropic_stream",
          url: `${url}/messages`,
          statusCode: anthropicStream.status,
          summary: anthropicStream.ok ? `Anthropic stream events=${anthropicStream.events.length}` : anthropicStream.text || "Anthropic stream failed"
        });

        const canonical = canonicalizeResolvedBaseUrl(url);
        const result: DetectionResult = {
          status: anthropicModelsResponse.ok && anthropicModelIds.length > 0 ? "ok" : "partial_compatible",
          protocol: "anthropic-compatible",
          resolvedBaseUrl: url,
          ...canonical,
          triedUrls,
          supportsResponsesApi: false,
          models: toModelOptions(anthropicModelIds),
          evidence,
          warning:
            anthropicModelsResponse.ok && anthropicModelIds.length > 0
              ? "已识别 Anthropic-compatible endpoint；当前评分套件仍以 OpenAI-compatible 为执行协议。"
              : "已识别 Anthropic-compatible messages endpoint，但模型目录不可用；当前评分套件仍以 OpenAI-compatible 为执行协议。"
        };
        const score = 90 + (anthropicModelIds.length > 0 ? 45 : anthropicModelsResponse.ok ? 8 : 0) + (url.endsWith("/v1") ? 3 : 0);
        candidates.push({ result, score });
        continue;
      }
    } catch (error) {
      evidence.push({
        step: "network",
        url,
        summary: error instanceof Error ? error.message : "network error"
      });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((left, right) => right.score - left.score);
    const best = candidates[0]?.result;
    if (best) {
      return {
        ...best,
        evidence
      };
    }
  }

  const lastEvidence = evidence[evidence.length - 1];
  const status = sawAuthError ? "auth_error" : lastEvidence?.step === "network" ? "network_error" : classifyStatus(lastEvidence?.statusCode);

  return {
    status,
    protocol: "unknown",
    resolvedBaseUrl: triedUrls.at(-1) ?? input.baseUrl,
    ...canonicalizeResolvedBaseUrl(triedUrls.at(-1) ?? input.baseUrl),
    triedUrls,
    supportsResponsesApi: false,
    models: [],
    evidence,
    warning:
      status === "not_found"
        ? "未找到兼容 endpoint；如果你的 relay 缺少 /v1，请检查 base_url。"
        : status === "network_error"
          ? "网络请求失败，请检查 relay 是否可达。"
          : "未能确认 OpenAI-compatible 协议。"
  };
}
