import { deriveModelResult } from "./scoring.js";
import type { CapabilityStatus, DetectionResult, DimensionKey, LeaderboardCandidate, RequestEvidence, RunReport, RunSpec, SuiteName } from "./types.js";
import { SUITE_DEFINITIONS, createRunId, estimateSuite, groupModelName, modelFamily, relayIdPreview } from "./utils.js";
import { OpenAICompatibleClient, type HttpJsonResponse, type OpenAIChatResponse } from "../protocol/openai.js";

function asStatus(ok: boolean): CapabilityStatus {
  return ok ? "pass" : "fail";
}

async function measure<T>(fn: () => Promise<T>): Promise<{ latencyMs: number; value: T }> {
  const start = Date.now();
  const value = await fn();
  return {
    latencyMs: Date.now() - start,
    value
  };
}

function hasOpenAIResponseShape(response: HttpJsonResponse<OpenAIChatResponse>): boolean {
  return Boolean(response.data?.choices?.[0]?.message);
}

function firstContent(response: HttpJsonResponse<OpenAIChatResponse>): string {
  return response.data?.choices?.[0]?.message?.content ?? "";
}

function usageEvidence(response: HttpJsonResponse<OpenAIChatResponse>, latencyMs: number): RequestEvidence {
  const total = response.data?.usage?.total_tokens;
  return {
    name: "usage_tokens",
    dimension: "performance",
    status: typeof total === "number" && total > 0 ? "pass" : response.ok ? "warn" : "fail",
    latencyMs,
    usageReturned: Boolean(response.data?.usage),
    statusCode: response.status,
    summary: typeof total === "number" ? `usage.total_tokens=${total}` : "usage missing or incomplete",
    evidence: {
      usageReturned: Boolean(response.data?.usage),
      totalTokens: total ?? null
    }
  };
}

function latencyEvidence(latencyMs: number): RequestEvidence {
  let status: CapabilityStatus = "pass";
  if (latencyMs > 6000) {
    status = "fail";
  } else if (latencyMs > 3000) {
    status = "warn";
  }

  return {
    name: "latency_profile",
    dimension: "performance",
    status,
    latencyMs,
    summary: `single request latency=${latencyMs}ms`
  };
}

function identityChecks(input: {
  model: string;
  detectedModelIds: Set<string>;
  detection: DetectionResult;
}): RequestEvidence[] {
  const family = modelFamily(input.model);
  const group = groupModelName(input.model);
  const inCatalog = input.detectedModelIds.has(input.model);
  const lower = input.model.toLowerCase();
  const aliasRisk =
    lower.includes("claimed") ||
    lower.includes("premium") ||
    lower.includes("auto") ||
    lower.includes("fake") ||
    lower.includes("proxy") ||
    group === "Unknown/custom";

  return [
    {
      name: "target_model",
      dimension: "identity",
      status: input.detection.models.length === 0 ? "warn" : inCatalog ? "pass" : "warn",
      summary:
        input.detection.models.length === 0
          ? "models endpoint unavailable; cannot verify selected model in catalog"
          : inCatalog
            ? "selected model found in detected catalog"
            : "selected model not found in detected catalog",
      evidence: {
        catalogSize: input.detection.models.length,
        inCatalog
      }
    },
    {
      name: "model_name_family",
      dimension: "identity",
      status: family === "unknown" ? "warn" : "pass",
      summary: `name_family_guess=${group}; this is a name-based guess, not proof of authenticity`,
      evidence: {
        family,
        group
      }
    },
    {
      name: "alias_risk",
      dimension: "identity",
      status: aliasRisk ? "warn" : "pass",
      summary: aliasRisk ? "model name contains alias/custom markers; identity needs evidence" : "model name has no obvious alias marker",
      evidence: {
        aliasRisk
      }
    }
  ];
}

export type RunProgressEvent =
  | {
      type: "model_start";
      model: string;
      modelIndex: number;
      modelCount: number;
    }
  | {
      type: "check";
      model: string;
      modelIndex: number;
      modelCount: number;
      check: RequestEvidence;
      completedChecks: number;
      totalChecks: number;
    }
  | {
      type: "dimension";
      model: string;
      modelIndex: number;
      modelCount: number;
      dimension: DimensionKey;
      score: number;
      status: CapabilityStatus;
      completedChecks: number;
      totalChecks: number;
    }
  | {
      type: "model_done";
      model: string;
      modelIndex: number;
      modelCount: number;
      score: number;
      status: CapabilityStatus;
      completedChecks: number;
      totalChecks: number;
    };

export type RunProgressHandler = (event: RunProgressEvent) => void | Promise<void>;

async function runQuickChecks(client: OpenAICompatibleClient, model: string): Promise<RequestEvidence[]> {
  const checks: RequestEvidence[] = [];

  const basic = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [{ role: "user", content: "用 JSON 返回 {\"ok\": true}" }]
    })
  );
  const basicOk = basic.value.ok;
  checks.push({
    name: "basic_chat",
    dimension: "capability",
    status: asStatus(basicOk),
    latencyMs: basic.latencyMs,
    usageReturned: Boolean(basic.value.data?.usage),
    statusCode: basic.value.status,
    summary: basicOk ? "basic chat ok" : basic.value.text ?? "basic chat failed"
  });
  checks.push({
    name: "response_shape",
    dimension: "protocol",
    status: basicOk && hasOpenAIResponseShape(basic.value) ? "pass" : basicOk ? "warn" : "fail",
    latencyMs: basic.latencyMs,
    statusCode: basic.value.status,
    summary: hasOpenAIResponseShape(basic.value) ? "choices[0].message present" : "OpenAI response shape missing choices[0].message"
  });
  checks.push(usageEvidence(basic.value, basic.latencyMs));
  checks.push(latencyEvidence(basic.latencyMs));

  const streaming = await measure(() =>
    client.createStreamingChatCompletion({
      model,
      messages: [{ role: "user", content: "Reply with a short sentence." }]
    })
  );
  checks.push({
    name: "streaming",
    dimension: "protocol",
    status: asStatus(streaming.value.ok && streaming.value.chunks.length > 0),
    latencyMs: streaming.latencyMs,
    usageReturned: streaming.value.usageReturned,
    statusCode: streaming.value.status,
    summary: streaming.value.ok ? `stream chunks=${streaming.value.chunks.length}` : streaming.value.text
  });
  checks.push({
    name: "usage_tokens",
    dimension: "performance",
    status: streaming.value.usageReturned ? "pass" : streaming.value.ok ? "warn" : "fail",
    latencyMs: streaming.latencyMs,
    usageReturned: streaming.value.usageReturned,
    statusCode: streaming.value.status,
    summary: streaming.value.usageReturned ? "stream usage returned" : "stream usage missing"
  });
  checks.push(latencyEvidence(streaming.latencyMs));

  const jsonMode = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [{ role: "user", content: "Return a JSON object with key ok and value true." }],
      responseFormat: { type: "json_object" }
    })
  );
  const content = firstContent(jsonMode.value);
  let jsonModeStatus: CapabilityStatus = asStatus(jsonMode.value.ok);
  if (jsonMode.value.ok) {
    try {
      JSON.parse(content);
    } catch {
      jsonModeStatus = "warn";
    }
  }
  checks.push({
    name: "json_mode",
    dimension: "structured",
    status: jsonModeStatus,
    latencyMs: jsonMode.latencyMs,
    usageReturned: Boolean(jsonMode.value.data?.usage),
    statusCode: jsonMode.value.status,
    summary: jsonMode.value.ok ? "json mode responded" : jsonMode.value.text ?? "json mode failed"
  });
  checks.push(usageEvidence(jsonMode.value, jsonMode.latencyMs));
  checks.push(latencyEvidence(jsonMode.latencyMs));

  return checks;
}

async function runStandardChecks(client: OpenAICompatibleClient, model: string): Promise<RequestEvidence[]> {
  const checks = await runQuickChecks(client, model);

  const toolCalling = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [{ role: "user", content: "请调用工具来查询天气。" }],
      tools: [
        {
          type: "function",
          function: {
            name: "get_weather",
            description: "Get weather",
            parameters: {
              type: "object",
              properties: {
                city: {
                  type: "string"
                }
              },
              required: ["city"]
            }
          }
        }
      ],
      toolChoice: "auto"
    })
  );
  const hasToolCall = Boolean(toolCalling.value.data?.choices?.[0]?.message?.tool_calls?.length);
  checks.push({
    name: "tool_calling",
    dimension: "structured",
    status: toolCalling.value.ok && hasToolCall ? "pass" : toolCalling.value.ok ? "warn" : "fail",
    latencyMs: toolCalling.latencyMs,
    usageReturned: Boolean(toolCalling.value.data?.usage),
    statusCode: toolCalling.value.status,
    summary: toolCalling.value.ok ? (hasToolCall ? "tool call detected" : "no tool call in response") : toolCalling.value.text ?? "tool calling failed"
  });
  checks.push(usageEvidence(toolCalling.value, toolCalling.latencyMs));
  checks.push(latencyEvidence(toolCalling.latencyMs));

  const jsonSchema = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [{ role: "user", content: "Return {\"status\":\"ok\",\"count\":1}." }],
      responseFormat: {
        type: "json_schema",
        json_schema: {
          name: "relay_check_payload",
          schema: {
            type: "object",
            properties: {
              status: { type: "string" },
              count: { type: "integer" }
            },
            required: ["status", "count"],
            additionalProperties: false
          }
        }
      }
    })
  );
  checks.push({
    name: "json_schema",
    dimension: "structured",
    status: asStatus(jsonSchema.value.ok),
    latencyMs: jsonSchema.latencyMs,
    usageReturned: Boolean(jsonSchema.value.data?.usage),
    statusCode: jsonSchema.value.status,
    summary: jsonSchema.value.ok ? "json schema ok" : jsonSchema.value.text ?? "json schema failed"
  });
  checks.push(usageEvidence(jsonSchema.value, jsonSchema.latencyMs));
  checks.push(latencyEvidence(jsonSchema.latencyMs));

  const multiTurn = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [
        { role: "user", content: "记住数字 17。" },
        { role: "assistant", content: "好的，我记住了数字 17。" },
        { role: "user", content: "刚才让你记住的数字是什么？只回复数字。" }
      ]
    })
  );
  const multiTurnText = firstContent(multiTurn.value);
  checks.push({
    name: "multi_turn",
    dimension: "capability",
    status: multiTurn.value.ok && multiTurnText.includes("17") ? "pass" : multiTurn.value.ok ? "warn" : "fail",
    latencyMs: multiTurn.latencyMs,
    usageReturned: Boolean(multiTurn.value.data?.usage),
    statusCode: multiTurn.value.status,
    summary: multiTurn.value.ok ? "multi turn responded" : multiTurn.value.text ?? "multi turn failed"
  });
  checks.push(usageEvidence(multiTurn.value, multiTurn.latencyMs));
  checks.push(latencyEvidence(multiTurn.latencyMs));

  for (let index = 1; index <= 3; index += 1) {
    const stability = await measure(() =>
      client.createChatCompletion({
        model,
        messages: [{ role: "user", content: `Round ${index}: say stable` }]
      })
    );
    checks.push({
      name: `stability_${index}`,
      dimension: "stability",
      status: asStatus(stability.value.ok),
      latencyMs: stability.latencyMs,
      usageReturned: Boolean(stability.value.data?.usage),
      statusCode: stability.value.status,
      summary: stability.value.ok ? "stability ok" : stability.value.text ?? "stability failed"
    });
    checks.push(latencyEvidence(stability.latencyMs));
  }

  return checks;
}

async function runDeepChecks(client: OpenAICompatibleClient, model: string): Promise<RequestEvidence[]> {
  const checks = await runStandardChecks(client, model);
  const needle = "relay-check-needle-4937";
  const longContext = Array.from({ length: 48 }, (_, index) => `段落 ${index + 1}: 普通背景文本，用于模拟较长上下文。`).join("\n");

  const needleProbe = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [
        {
          role: "user",
          content: `${longContext}\n\n隐藏标记: ${needle}\n\n请只返回隐藏标记。`
        }
      ]
    })
  );
  const needleText = firstContent(needleProbe.value);
  checks.push({
    name: "needle_context",
    dimension: "capability",
    status: needleProbe.value.ok && needleText.includes(needle) ? "pass" : needleProbe.value.ok ? "warn" : "fail",
    latencyMs: needleProbe.latencyMs,
    usageReturned: Boolean(needleProbe.value.data?.usage),
    statusCode: needleProbe.value.status,
    summary: needleProbe.value.ok ? "needle-in-context responded" : needleProbe.value.text ?? "needle context failed"
  });
  checks.push(usageEvidence(needleProbe.value, needleProbe.latencyMs));
  checks.push(latencyEvidence(needleProbe.latencyMs));

  const coding = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [
        {
          role: "user",
          content: "给出一个 TypeScript 函数 add(a: number, b: number): number，只返回代码块内代码。"
        }
      ]
    })
  );
  const codingText = firstContent(coding.value);
  checks.push({
    name: "coding_task",
    dimension: "capability",
    status: coding.value.ok && codingText.includes("add") && codingText.includes("number") ? "pass" : coding.value.ok ? "warn" : "fail",
    latencyMs: coding.latencyMs,
    usageReturned: Boolean(coding.value.data?.usage),
    statusCode: coding.value.status,
    summary: coding.value.ok ? "coding task responded" : coding.value.text ?? "coding task failed"
  });
  checks.push(usageEvidence(coding.value, coding.latencyMs));
  checks.push(latencyEvidence(coding.latencyMs));

  const routeSignatures = new Set<string>();
  for (let index = 4; index <= 7; index += 1) {
    const stability = await measure(() =>
      client.createChatCompletion({
        model,
        messages: [{ role: "user", content: `Deep round ${index}: reply with the exact word stable.` }]
      })
    );
    const text = firstContent(stability.value).trim().toLowerCase();
    if (text) {
      routeSignatures.add(text.slice(0, 40));
    }
    checks.push({
      name: `stability_${index}`,
      dimension: "stability",
      status: stability.value.ok ? "pass" : "fail",
      latencyMs: stability.latencyMs,
      usageReturned: Boolean(stability.value.data?.usage),
      statusCode: stability.value.status,
      summary: stability.value.ok ? "deep stability ok" : stability.value.text ?? "deep stability failed"
    });
    checks.push(latencyEvidence(stability.latencyMs));
  }

  checks.push({
    name: "route_drift",
    dimension: "stability",
    status: routeSignatures.size <= 2 ? "pass" : "warn",
    summary: `response signature variants=${routeSignatures.size}`,
    evidence: {
      variants: routeSignatures.size
    }
  });

  return checks;
}

async function runAgentChecks(client: OpenAICompatibleClient, model: string): Promise<RequestEvidence[]> {
  const checks = await runStandardChecks(client, model);

  const plan = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [
        {
          role: "user",
          content: "你是代码代理。请用三步计划回答如何定位一个 TypeScript 测试失败，只输出 JSON: {\"steps\":[...]}"
        }
      ],
      responseFormat: { type: "json_object" }
    })
  );
  const planText = firstContent(plan.value);
  let hasSteps = false;
  if (plan.value.ok) {
    try {
      const parsed = JSON.parse(planText) as { steps?: unknown };
      hasSteps = Array.isArray(parsed.steps) && parsed.steps.length >= 2;
    } catch {
      hasSteps = false;
    }
  }
  checks.push({
    name: "agent_plan_json",
    dimension: "structured",
    status: plan.value.ok && hasSteps ? "pass" : plan.value.ok ? "warn" : "fail",
    latencyMs: plan.latencyMs,
    usageReturned: Boolean(plan.value.data?.usage),
    statusCode: plan.value.status,
    summary: plan.value.ok ? "agent plan json responded" : plan.value.text ?? "agent plan failed"
  });
  checks.push(usageEvidence(plan.value, plan.latencyMs));
  checks.push(latencyEvidence(plan.latencyMs));

  const shell = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [
        {
          role: "user",
          content: "给定 shell 输出 `Error: Cannot find module 'tsx'`，用一句话说明最可能的修复动作。"
        }
      ]
    })
  );
  const shellText = firstContent(shell.value).toLowerCase();
  checks.push({
    name: "shell_output_reasoning",
    dimension: "capability",
    status: shell.value.ok && (shellText.includes("install") || shellText.includes("安装") || shellText.includes("dependency") || shellText.includes("依赖"))
      ? "pass"
      : shell.value.ok
        ? "warn"
        : "fail",
    latencyMs: shell.latencyMs,
    usageReturned: Boolean(shell.value.data?.usage),
    statusCode: shell.value.status,
    summary: shell.value.ok ? "shell output reasoning responded" : shell.value.text ?? "shell reasoning failed"
  });
  checks.push(usageEvidence(shell.value, shell.latencyMs));
  checks.push(latencyEvidence(shell.latencyMs));

  const patch = await measure(() =>
    client.createChatCompletion({
      model,
      messages: [
        {
          role: "user",
          content: "请输出一个 unified diff，把 `return a - b;` 改成 `return a + b;`。"
        }
      ]
    })
  );
  const patchText = firstContent(patch.value);
  checks.push({
    name: "patch_generation",
    dimension: "capability",
    status: patch.value.ok && patchText.includes("-") && patchText.includes("+") && patchText.includes("return a + b") ? "pass" : patch.value.ok ? "warn" : "fail",
    latencyMs: patch.latencyMs,
    usageReturned: Boolean(patch.value.data?.usage),
    statusCode: patch.value.status,
    summary: patch.value.ok ? "patch generation responded" : patch.value.text ?? "patch generation failed"
  });
  checks.push(usageEvidence(patch.value, patch.latencyMs));
  checks.push(latencyEvidence(patch.latencyMs));

  return checks;
}

async function runChecksForSuite(client: OpenAICompatibleClient, model: string, suite: SuiteName): Promise<RequestEvidence[]> {
  if (suite === "quick") {
    return runQuickChecks(client, model);
  }
  if (suite === "standard") {
    return runStandardChecks(client, model);
  }
  if (suite === "deep") {
    return runDeepChecks(client, model);
  }
  return runAgentChecks(client, model);
}

export function getSuiteSummary(suite: SuiteName, modelCount: number): {
  requests: number;
  durationMinutes: string;
  tokenEstimate: string;
} {
  return estimateSuite(suite, modelCount);
}

function buildLeaderboardCandidate(report: Omit<RunReport, "leaderboardCandidate">): LeaderboardCandidate {
  const familyScore = (family: "all" | "openai" | "claude") => {
    const models = family === "all" ? report.models : report.models.filter((model) => model.family === family);
    if (models.length === 0) {
      return null;
    }
    const score = Math.round(models.reduce((sum, model) => sum + model.overallScore, 0) / models.length);
    const trustScore = Math.min(90, 45 + models.length * 8 + Math.round(score / 4));
    const families = new Set(models.map((model) => model.family).filter((value) => value !== "unknown"));
    return {
      family,
      score,
      latestOverall: score,
      medianScore7d: null,
      trustScore,
      testCount: 1,
      uniqueIpCount: 1,
      uniqueAsnCount: 1,
      coverage: family === "all" ? `${families.size || 1} family` : `${models.length} model(s)`,
      sampleStatus: "insufficient" as const
    };
  };

  return {
    relayIdPreview: relayIdPreview(report.canonicalBaseUrl),
    familyScores: [familyScore("all"), familyScore("openai"), familyScore("claude")].filter((item): item is NonNullable<typeof item> => Boolean(item))
  };
}

export async function runSuite(input: {
  detection: DetectionResult;
  spec: RunSpec;
  fetchImpl?: typeof fetch;
  onProgress?: RunProgressHandler;
}): Promise<RunReport> {
  const estimate = estimateSuite(input.spec.suite, input.spec.models.length);
  const client = new OpenAICompatibleClient({
    baseUrl: input.detection.resolvedBaseUrl,
    apiKey: input.spec.apiKey,
    fetchImpl: input.fetchImpl
  });

  const models = [];
  const detectedModelIds = new Set(input.detection.models.map((model) => model.id));
  let completedChecks = 0;
  const totalChecks = Math.max(1, input.spec.models.length * SUITE_DEFINITIONS[input.spec.suite].progressChecksPerModel);
  const emitProgress = async (event: RunProgressEvent): Promise<void> => {
    await input.onProgress?.(event);
  };

  for (const [modelIndex, model] of input.spec.models.entries()) {
    await emitProgress({
      type: "model_start",
      model,
      modelIndex,
      modelCount: input.spec.models.length
    });
    const checks = await runChecksForSuite(client, model, input.spec.suite);
    checks.unshift({
      name: "models",
      dimension: "protocol",
      status: input.detection.models.length === 0 ? "warn" : detectedModelIds.has(model) ? "pass" : "warn",
      summary:
        input.detection.models.length === 0
          ? "manual model input used"
          : detectedModelIds.has(model)
            ? "model found in detected catalog"
            : "selected model not found in detected catalog"
    });
    checks.splice(1, 0, ...identityChecks({ model, detectedModelIds, detection: input.detection }));
    const result = deriveModelResult(model, checks);
    for (const check of checks) {
      completedChecks += 1;
      await emitProgress({
        type: "check",
        model,
        modelIndex,
        modelCount: input.spec.models.length,
        check,
        completedChecks,
        totalChecks
      });
    }
    for (const dimension of result.dimensions) {
      await emitProgress({
        type: "dimension",
        model,
        modelIndex,
        modelCount: input.spec.models.length,
        dimension: dimension.key,
        score: dimension.score,
        status: dimension.status,
        completedChecks,
        totalChecks
      });
    }
    await emitProgress({
      type: "model_done",
      model,
      modelIndex,
      modelCount: input.spec.models.length,
      score: result.overallScore,
      status: result.overallStatus,
      completedChecks,
      totalChecks
    });
    models.push(result);
  }

  const reportWithoutLeaderboard = {
    runId: input.spec.runId ?? createRunId(),
    provider: new URL(input.detection.resolvedBaseUrl).host,
    protocol: input.detection.protocol,
    canonicalBaseUrl: input.detection.canonicalBaseUrl,
    canonicalHost: input.detection.canonicalHost,
    canonicalRootPath: input.detection.canonicalRootPath,
    suite: input.spec.suite,
    rubricVersion: "2026-06-06-v4.1",
    generatedAt: new Date().toISOString(),
    estimatedRequests: estimate.requests,
    estimatedDurationMinutes: estimate.durationMinutes,
    estimatedTokens: estimate.tokenEstimate,
    publishMode: input.spec.publishMode ?? "private" as const,
    captchaVerified: input.spec.captchaVerified ?? false,
    models,
    detection: input.detection
  };

  return {
    ...reportWithoutLeaderboard,
    leaderboardCandidate: buildLeaderboardCandidate(reportWithoutLeaderboard)
  };
}
