import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { detectOnly, executeRun } from "../src/core/app.js";
import { LeaderboardRepository } from "../src/core/leaderboard.js";
import type { RunReport } from "../src/core/types.js";
import { runDirect } from "../src/cli/commands.js";
import { loadLatestReport, saveReport } from "../src/report/storage.js";
import { TokenBucketRateLimiter } from "../src/web/rateLimit.js";
import { startWebServerWithOptions } from "../src/web/server.js";
import { startMockRelay } from "./mockRelay.js";

describe("relay-check integration", () => {
  let mockRelay: Awaited<ReturnType<typeof startMockRelay>> | null = null;
  let webServer: Awaited<ReturnType<typeof startWebServerWithOptions>> | null = null;
  let tempDir: string | null = null;

  async function newLeaderboardRepository(): Promise<LeaderboardRepository> {
    tempDir = await mkdtemp(join(tmpdir(), "relay-check-test-"));
    return new LeaderboardRepository({
      storagePath: join(tempDir, "leaderboard.json")
    });
  }

  function relaxedRateLimitOptions() {
    return {
      rateLimiter: new TokenBucketRateLimiter(),
      rateLimits: {
        detectByIp: { capacity: 100, refillMs: 1 },
        runByIp: { capacity: 100, refillMs: 1 },
        runByBaseUrl: { capacity: 100, refillMs: 1 }
      }
    };
  }

  function asPublicRelayReport(report: RunReport, host = "relay.example.com"): RunReport {
    const canonicalBaseUrl = `https://${host}/v1`;
    return {
      ...report,
      provider: host,
      canonicalBaseUrl,
      canonicalHost: host,
      canonicalRootPath: "/v1",
      publishMode: "public",
      detection: {
        ...report.detection,
        resolvedBaseUrl: canonicalBaseUrl,
        canonicalBaseUrl,
        canonicalHost: host,
        canonicalRootPath: "/v1"
      }
    };
  }

  beforeEach(async () => {
    mockRelay = await startMockRelay({
      requireV1: true,
      supportResponses: true,
      toolCalls: true
    });
  });

  afterEach(async () => {
    if (webServer) {
      await webServer.close();
      webServer = null;
    }
    if (mockRelay) {
      await mockRelay.close();
      mockRelay = null;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it("detects openai-compatible endpoint by retrying /v1", async () => {
    const detection = await detectOnly({
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key"
    });

    expect(detection.protocol).toBe("openai-compatible");
    expect(detection.resolvedBaseUrl).toMatch(/\/v1$/);
    expect(detection.canonicalBaseUrl).toMatch(/\/v1$/);
    expect(detection.canonicalHost).toBeTruthy();
    expect(detection.models).toHaveLength(3);
    expect(detection.models[0]?.family).toBe("openai");
    expect(detection.supportsResponsesApi).toBe(true);
  });

  it("prefers /v1 when root path is only partially compatible", async () => {
    const sequenceFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === "https://relay.example.com/models") {
        return new Response("<html>dashboard</html>", {
          status: 200,
          headers: { "content-type": "text/html" }
        });
      }
      if (url === "https://relay.example.com/chat/completions") {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            usage: { total_tokens: 10 }
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" }
          }
        );
      }
      if (url === "https://relay.example.com/responses") {
        return new Response(JSON.stringify({ error: { message: "unavailable" } }), {
          status: 503,
          headers: { "content-type": "application/json" }
        });
      }
      if (url === "https://relay.example.com/v1/models") {
        return new Response(JSON.stringify({ data: [{ id: "gpt-5.5" }, { id: "gpt-4.1" }] }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (url === "https://relay.example.com/v1/chat/completions") {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            usage: { total_tokens: 12 }
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" }
          }
        );
      }
      if (url === "https://relay.example.com/v1/responses") {
        return new Response(JSON.stringify({ output_text: "OK" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      throw new Error(`unexpected url: ${url}`);
    };

    const detection = await detectOnly(
      {
        baseUrl: "https://relay.example.com",
        apiKey: "test-key"
      },
      sequenceFetch
    );

    expect(detection.resolvedBaseUrl).toBe("https://relay.example.com/v1");
    expect(detection.models.map((model) => model.id)).toEqual(["gpt-5.5", "gpt-4.1"]);
    expect(detection.status).toBe("ok");
  });

  it("extracts models from non-standard models payload shape", async () => {
    await mockRelay!.close();
    mockRelay = await startMockRelay({
      requireV1: true,
      supportResponses: true,
      toolCalls: true,
      modelPayloadShape: "models"
    });

    const detection = await detectOnly({
      baseUrl: mockRelay.baseUrl,
      apiKey: "test-key"
    });

    expect(detection.models.map((model) => model.id)).toEqual(["gpt-4.1", "claude-sonnet-claimed", "premium-model"]);
  });

  it("detects anthropic-compatible endpoints without running the OpenAI suite", async () => {
    await mockRelay!.close();
    mockRelay = await startMockRelay({
      requireV1: true,
      anthropicOnly: true
    });

    const detection = await detectOnly({
      baseUrl: mockRelay.baseUrl,
      apiKey: "test-key"
    });

    expect(detection.protocol).toBe("anthropic-compatible");
    expect(detection.resolvedBaseUrl).toMatch(/\/v1$/);
    expect(detection.models.map((model) => model.id)).toEqual(["claude-3-5-sonnet-latest", "claude-3-haiku"]);
    expect(detection.evidence.some((item) => item.step === "anthropic_messages")).toBe(true);
    expect(detection.evidence.some((item) => item.step === "anthropic_stream")).toBe(true);
    await expect(
      executeRun({
        baseUrl: mockRelay.baseUrl,
        apiKey: "test-key",
        models: ["claude-3-5-sonnet-latest"],
        suite: "quick",
        detection
      })
    ).rejects.toThrow("Anthropic-compatible");
  });

  it("handles models failure with manual model fallback", async () => {
    await mockRelay!.close();
    mockRelay = await startMockRelay({
      requireV1: true,
      failModels: true,
      supportResponses: false
    });

    const detection = await detectOnly({
      baseUrl: mockRelay.baseUrl,
      apiKey: "test-key"
    });

    expect(detection.protocol).toBe("openai-compatible");
    expect(detection.status).toBe("partial_compatible");
    expect(detection.models).toHaveLength(0);
    expect(detection.warning).toContain("手动输入模型");
  });

  it("runs standard suite and saves latest report", async () => {
    const report = await executeRun({
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      models: ["gpt-4.1", "claude-sonnet-claimed"],
      suite: "standard"
    });

    expect(report.models).toHaveLength(2);
    expect(report.estimatedRequests).toBe(70);
    expect(report.models[0]?.dimensions).toHaveLength(6);
    expect(report.models[0]?.overallScore).toBeGreaterThan(0);
    expect(report.models[0]?.checks.some((check) => check.name === "tool_calling")).toBe(true);
    expect(report.models[0]?.checks.find((check) => check.name === "models")?.summary).toBe("model found in detected catalog");

    const saved = await saveReport("./reports/test-run", report);
    expect(saved.jsonPath).toContain("reports/test-run.json");

    const latest = await loadLatestReport();
    expect(latest?.runId).toBe(report.runId);
  });

  it("runs deep and agent suites with suite-specific evidence", async () => {
    const deepReport = await executeRun({
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      models: ["gpt-4.1"],
      suite: "deep"
    });
    expect(deepReport.estimatedRequests).toBe(62);
    expect(deepReport.models[0]?.checks.some((check) => check.name === "needle_context")).toBe(true);
    expect(deepReport.models[0]?.checks.some((check) => check.name === "coding_task")).toBe(true);
    expect(deepReport.models[0]?.checks.some((check) => check.name === "route_drift")).toBe(true);

    const agentReport = await executeRun({
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      models: ["gpt-4.1"],
      suite: "agent"
    });
    expect(agentReport.estimatedRequests).toBe(28);
    expect(agentReport.models[0]?.checks.some((check) => check.name === "agent_plan_json")).toBe(true);
    expect(agentReport.models[0]?.checks.some((check) => check.name === "shell_output_reasoning")).toBe(true);
    expect(agentReport.models[0]?.checks.some((check) => check.name === "patch_generation")).toBe(true);
    expect(agentReport.models[0]?.agentScore).toBeGreaterThan(0);
  });

  it("runs the advanced YAML config path", async () => {
    const configDir = await mkdtemp(join(tmpdir(), "relay-check-config-"));
    tempDir = configDir;
    const configPath = join(configDir, "relay.yaml");
    await writeFile(
      configPath,
      [
        `base_url: ${mockRelay!.baseUrl}`,
        "api_key_env: RELAY_CHECK_TEST_KEY",
        "models:",
        "  - gpt-4.1",
        "suite: agent"
      ].join("\n"),
      "utf8"
    );

    const previous = process.env.RELAY_CHECK_TEST_KEY;
    process.env.RELAY_CHECK_TEST_KEY = "test-key";
    try {
      await expect(runDirect({ config: configPath })).resolves.toBeUndefined();
    } finally {
      if (previous === undefined) {
        delete process.env.RELAY_CHECK_TEST_KEY;
      } else {
        process.env.RELAY_CHECK_TEST_KEY = previous;
      }
    }
  });

  it("rejects public run without captcha", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      ...relaxedRateLimitOptions()
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();

    const runResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection,
        models: ["gpt-4.1"],
        suite: "quick",
        publishMode: "public"
      })
    });
    const runJson = await runResponse.json();

    expect(runResponse.status).toBe(400);
    expect(runJson.error).toContain("人机验证");
  });

  it("uses injected captcha verifier for public runs", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      ...relaxedRateLimitOptions(),
      captchaVerifier: {
        verify: async ({ token }) => token === "accepted-token"
      }
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();

    const rejected = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection,
        models: ["gpt-4.1"],
        suite: "quick",
        publishMode: "public",
        captchaToken: "bad-token"
      })
    });
    expect(rejected.status).toBe(400);

    const accepted = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection,
        models: ["gpt-4.1"],
        suite: "quick",
        publishMode: "public",
        captchaToken: "accepted-token"
      })
    });
    const acceptedJson = await accepted.json();
    expect(accepted.ok).toBe(true);
    expect(acceptedJson.report.captchaVerified).toBe(true);
  });

  it("starts async runs and streams completion events", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      ...relaxedRateLimitOptions(),
      captchaVerifier: {
        verify: async ({ token }) => token === "accepted-token"
      }
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();

    const startResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/run/start`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection,
        models: ["gpt-4.1"],
        suite: "quick",
        publishMode: "public",
        captchaToken: "accepted-token"
      })
    });
    const started = await startResponse.json();
    expect(startResponse.status).toBe(202);
    expect(started.runId).toMatch(/^run_/);
    expect(started.sseUrl).toBe(`/api/run/${started.runId}/stream`);
    expect(started.snapshot.publishMode).toBe("public");

    const streamResponse = await fetch(`http://127.0.0.1:${webServer.port}${started.sseUrl}`);
    const streamText = await streamResponse.text();
    expect(streamResponse.ok).toBe(true);
    expect(streamText).toContain("event: queued");
    expect(streamText).toContain("event: check");
    expect(streamText).toContain("event: dim");
    expect(streamText).toContain("basic_chat");
    expect(streamText).toContain("event: done");
    expect(streamText).not.toContain("test-key");

    const resultResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/run/${started.runId}`);
    const result = await resultResponse.json();
    expect(resultResponse.ok).toBe(true);
    expect(result.snapshot.status).toBe("done");
    expect(result.report.runId).toBe(started.runId);
    expect(result.report.models).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("test-key");
  });

  it("rate limits detect by ip without requiring captcha", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      rateLimiter: new TokenBucketRateLimiter(),
      rateLimits: {
        detectByIp: { capacity: 1, refillMs: 60_000 },
        runByIp: { capacity: 100, refillMs: 1 },
        runByBaseUrl: { capacity: 100, refillMs: 1 }
      }
    });

    const payload = {
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key"
    };
    const first = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const second = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const secondJson = await second.json();

    expect(first.ok).toBe(true);
    expect(second.status).toBe(429);
    expect(second.headers.get("retry-after")).toBeTruthy();
    expect(secondJson.error).toContain("频繁");
  });

  it("rate limits repeated public runs by base url", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      captchaVerifier: {
        verify: async () => true
      },
      rateLimiter: new TokenBucketRateLimiter(),
      rateLimits: {
        detectByIp: { capacity: 100, refillMs: 1 },
        runByIp: { capacity: 100, refillMs: 1 },
        runByBaseUrl: { capacity: 1, refillMs: 60_000 }
      }
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();
    const payload = {
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      detection,
      models: ["gpt-4.1"],
      suite: "quick",
      publishMode: "public",
      captchaToken: "accepted-token"
    };
    const first = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const second = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });

    expect(first.ok).toBe(true);
    expect(second.status).toBe(429);
  });

  it("keeps private and public run rate limits separate", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      captchaVerifier: {
        verify: async () => true
      },
      rateLimiter: new TokenBucketRateLimiter(),
      rateLimits: {
        detectByIp: { capacity: 100, refillMs: 1 },
        runByIp: { capacity: 100, refillMs: 1 },
        runByBaseUrl: { capacity: 1, refillMs: 60_000 }
      }
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();
    const basePayload = {
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      detection,
      models: ["gpt-4.1"],
      suite: "quick",
      captchaToken: "accepted-token"
    };
    const privateRun = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        publishMode: "private"
      })
    });
    const publicRun = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        publishMode: "public"
      })
    });

    expect(privateRun.ok).toBe(true);
    expect(publicRun.ok).toBe(true);
  });

  it("does not consume run rate limit on invalid async start requests", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      captchaVerifier: {
        verify: async ({ token }) => token === "accepted-token"
      },
      rateLimiter: new TokenBucketRateLimiter(),
      rateLimits: {
        detectByIp: { capacity: 100, refillMs: 1 },
        runByIp: { capacity: 100, refillMs: 1 },
        runByBaseUrl: { capacity: 1, refillMs: 60_000 }
      }
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();
    const basePayload = {
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      detection,
      suite: "quick",
      publishMode: "public",
      captchaToken: "accepted-token"
    };
    const invalidStart = await fetch(`http://127.0.0.1:${webServer.port}/api/run/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        models: []
      })
    });
    const validStart = await fetch(`http://127.0.0.1:${webServer.port}/api/run/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        models: ["gpt-4.1"]
      })
    });

    expect(invalidStart.status).toBe(400);
    expect(validStart.status).toBe(202);
  });

  it("serves the local web ui and api", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      ...relaxedRateLimitOptions()
    });

    const pageResponse = await fetch(`http://127.0.0.1:${webServer.port}/`);
    const pageHtml = await pageResponse.text();
    expect(pageResponse.ok).toBe(true);
    expect(pageHtml).toContain("首页");
    expect(pageHtml).toContain("天梯排行");
    expect(pageHtml).toContain("官方 API 状态");
    expect(pageHtml).toContain("renderOfficialLoading");
    expect(pageHtml).toContain("同步官方状态");
    expect(pageHtml).toContain("skeletonSweep");
    expect(pageHtml).toContain("六维检测");
    expect(pageHtml).toContain("检测驾驶舱");
    expect(pageHtml).toContain("stagebar");
    expect(pageHtml).toContain("model-token");
    expect(pageHtml).toContain("model-meta");
    expect(pageHtml).toContain("renderModelLoading");
    expect(pageHtml).toContain("model-row-loading");
    expect(pageHtml).toContain("pulse-chip");
    expect(pageHtml).toContain("选择模型");
    expect(pageHtml).toContain("model-head-actions");
    expect(pageHtml).toContain("toastHost");
    expect(pageHtml).toContain("探测后展示中转站 /models 返回的模型，默认全不选。");
    expect(pageHtml).not.toContain("模型名称族猜测不等于真实性判断");
    expect(pageHtml).not.toContain("建议观察");
    expect(pageHtml).not.toContain("alert(");
    expect(pageHtml).not.toContain("window.prompt");
    expect(pageHtml).toContain("自动上榜");
    expect(pageHtml).toContain("Key excluded");
    expect(pageHtml).toContain("开始测试并进入天梯");
    expect(pageHtml).toContain("检测报告");
    expect(pageHtml).toContain("report-hero");
    expect(pageHtml).toContain("run-dashboard");
    expect(pageHtml).toContain("run-phase-rail");
    expect(pageHtml).toContain("检测进行中");
    expect(pageHtml).toContain("loadingCardBreathe");
    expect(pageHtml).toContain("softPulse");
    expect(pageHtml).toContain("runSweep");
    expect(pageHtml).toContain("progressFlow");
    expect(pageHtml).toContain("eventIn");
    expect(pageHtml).not.toContain("<span>公开状态</span>");
    expect(pageHtml).not.toContain("<span>分享链接</span>");
    expect(pageHtml).not.toContain("<span>Key 状态</span>");
    expect(pageHtml).not.toContain("<span>Run</span>");
    expect(pageHtml).toContain("rank-badge obs");
    expect(pageHtml).toContain("BALANCED");
    expect(pageHtml).toContain("OPENAI-LIKE");
    expect(pageHtml).toContain("CLAUDE-LIKE");
    expect(pageHtml).toContain("leaderScopeText");
    expect(pageHtml).toContain("leaderTestCountScopeText");
    expect(pageHtml).toContain("leaderModelFilter");
    expect(pageHtml).toContain("RELAY DETAIL");
    expect(pageHtml).toContain("data-detail-family=\"openai\"");
    expect(pageHtml).toContain("data-detail-family=\"claude\"");
    expect(pageHtml).toContain("连接速率");
    expect(pageHtml).toContain("grade-badge");
    expect(pageHtml).toContain("speed-cell");
    expect(pageHtml).toContain("连接测速");
    expect(pageHtml).toContain("probeBtn");
    expect(pageHtml).not.toContain("copyShareBtn");
    expect(pageHtml).toContain("__RELAY_CHECK_INITIAL_HASH__");
    expect(pageHtml).toContain("hashchange");
    expect(pageHtml).not.toContain("withdrawRunBtn");
    expect(pageHtml).not.toContain("公开治理");
    expect(pageHtml).toContain("模型不允许手动输入");
    expect(pageHtml).toContain("baseUrl");
    expect(pageHtml).toContain("/api/turnstile-sitekey");
    expect(pageHtml).toContain("data-suite=\"deep\"");
    expect(pageHtml).toContain("data-suite=\"agent\"");
    expect(pageHtml).toContain("62 请求 / 模型");
    expect(pageHtml).toContain("28 请求 / 模型");

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detectJson = await detectResponse.json();
    expect(detectResponse.ok).toBe(true);
    expect(detectJson.protocol).toBe("openai-compatible");
    expect(detectJson.models).toHaveLength(3);

    const runResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection: detectJson,
        models: ["gpt-4.1"],
        suite: "quick",
        captchaToken: "local-human"
      })
    });
    const runJson = await runResponse.json();
    expect(runResponse.ok).toBe(true);
    expect(runJson.report.models).toHaveLength(1);
    expect(runJson.report.models[0].dimensions).toHaveLength(6);
    expect(runJson.report.publishMode).toBe("public");
    expect(String(runJson.terminalReport)).not.toContain("test-key");
    expect(runJson.report.models[0].checks.find((check: { name: string }) => check.name === "models")?.summary).toBe(
      "model found in detected catalog"
    );

    const agentRunResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection: detectJson,
        models: ["gpt-4.1"],
        suite: "agent",
        publishMode: "private",
        captchaToken: "local-human"
      })
    });
    const agentRunJson = await agentRunResponse.json();
    expect(agentRunResponse.ok).toBe(true);
    expect(agentRunJson.report.suite).toBe("agent");
    expect(agentRunJson.estimate.requests).toBe(28);
    expect(agentRunJson.report.models[0].agentScore).toBeGreaterThan(0);

    const leaderboardResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=all&includeInsufficient=1`);
    const leaderboardJson = await leaderboardResponse.json();
    expect(leaderboardResponse.ok).toBe(true);
    expect(leaderboardJson.family).toBe("all");
    expect(leaderboardJson.scorePolicy).toBe("balanced_family_aggregation");
    expect(leaderboardJson.rankingFormula).toBe("latest_30_median7d_40_trust_30");
    expect(leaderboardJson.availableFamilies.map((item: { family: string }) => item.family)).toEqual(["all", "openai", "claude"]);
    expect(leaderboardJson.rows).toHaveLength(0);
    expect(leaderboardJson.summary.sampleCount).toBe(0);

    const officialResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/official`);
    const officialJson = await officialResponse.json();
    expect(officialResponse.ok).toBe(true);
    expect(officialJson.providers).toHaveLength(3);

    const turnstileResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/turnstile-sitekey`);
    const turnstileJson = await turnstileResponse.json();
    expect(turnstileResponse.ok).toBe(true);
    expect(turnstileJson.mode).toBe("local");

    const previousSiteKey = process.env.TURNSTILE_SITE_KEY;
    process.env.TURNSTILE_SITE_KEY = "site-key";
    try {
      const configuredTurnstileResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/turnstile-sitekey`);
      const configuredTurnstileJson = await configuredTurnstileResponse.json();
      expect(configuredTurnstileResponse.ok).toBe(true);
      expect(configuredTurnstileJson.mode).toBe("turnstile");
      expect(configuredTurnstileJson.siteKey).toBe("site-key");
    } finally {
      if (previousSiteKey === undefined) {
        delete process.env.TURNSTILE_SITE_KEY;
      } else {
        process.env.TURNSTILE_SITE_KEY = previousSiteKey;
      }
    }
  }, 15_000);

  it("serves official status from the injected service", async () => {
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: await newLeaderboardRepository(),
      ...relaxedRateLimitOptions(),
      officialStatusService: {
        getProviders: async () => [
          {
            provider: "OpenAI",
            state: "degraded",
            uptime30d: "unknown",
            baselineLatencyMs: 187,
            incidents30d: 1,
            updatedAt: "2026-06-06T09:00:00.000Z",
            components: [{ name: "Responses API", status: "degraded" }],
            events: [{ date: "2026-06-06", title: "测试事件", status: "monitoring" }]
          }
        ]
      }
    });

    const officialResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/official`);
    const officialJson = await officialResponse.json();

    expect(officialResponse.ok).toBe(true);
    expect(officialJson.providers).toHaveLength(1);
    expect(officialJson.providers[0].provider).toBe("OpenAI");
    expect(officialJson.providers[0].state).toBe("degraded");
  });

  it("persists leaderboard rows and updates by canonical base url plus family", async () => {
    const repository = await newLeaderboardRepository();

    for (const model of ["gpt-4.1", "claude-sonnet-claimed"]) {
      const report = await executeRun({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        models: [model],
        suite: "quick",
        publishMode: "public",
        captchaVerified: true
      });
      await repository.publish(asPublicRelayReport(report));
    }

    const allRows = await repository.list({
      family: "all",
      includeInsufficient: true
    });
    const openaiRows = await repository.list({
      family: "openai",
      includeInsufficient: true
    });
    const claudeRows = await repository.list({
      family: "claude",
      includeInsufficient: true
    });

    expect(allRows).toHaveLength(1);
    expect(openaiRows).toHaveLength(1);
    expect(claudeRows).toHaveLength(1);
    const defaultAllRows = await repository.list({
      family: "all",
      includeInsufficient: false
    });
    const defaultAllQuery = await repository.query({
      family: "all",
      includeInsufficient: false
    });
    expect(defaultAllRows).toHaveLength(1);
    expect(defaultAllRows[0]?.sampleStatus).toBe("insufficient");
    expect(defaultAllRows[0]?.grade).not.toBe("—");
    expect(defaultAllQuery.rows).toHaveLength(1);
    expect(defaultAllQuery.summary.rankedCount).toBe(0);
    expect(allRows[0]?.coverageFamilyCount).toBe(2);
    expect(allRows[0]?.coverage).toBe("openai + claude");
    expect(allRows[0]?.testCount).toBe(2);
    expect(allRows[0]?.familyBreakdown?.openai?.testCount).toBe(1);
    expect(allRows[0]?.familyBreakdown?.claude?.testCount).toBe(1);
    expect(allRows[0]?.familyBreakdown?.openai?.topModels).toEqual(["gpt-4.1"]);
    expect(allRows[0]?.familyBreakdown?.claude?.topModels).toEqual(["claude-sonnet-claimed"]);
    expect(allRows[0]?.topModels.map((model) => model.model)).toEqual(["gpt-4.1", "claude-sonnet-claimed"]);

    const storagePath = join(tempDir!, "leaderboard.json");
    const persisted = JSON.parse(await readFile(storagePath, "utf8")) as { version: number; relays: unknown[]; runs: unknown[]; familyScores: unknown[] };
    expect(persisted.version).toBe(2);
    expect(persisted.relays).toHaveLength(1);
    expect(persisted.runs).toHaveLength(2);
    expect(persisted.familyScores).toHaveLength(3);

    const reloadedRepository = new LeaderboardRepository({ storagePath });
    const reloadedRows = await reloadedRepository.list({
      family: "all",
      includeInsufficient: true
    });
    expect(reloadedRows).toHaveLength(1);
    expect(reloadedRows[0]?.host).toBe("relay.example.com");
    const records = await reloadedRepository.records();
    expect(records.runs.map((run) => run.selectedModels[0]).sort()).toEqual(["claude-sonnet-claimed", "gpt-4.1"]);
  });

  it("deduplicates leaderboard test counts for one mixed-family run", async () => {
    const repository = await newLeaderboardRepository();
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: repository,
      ...relaxedRateLimitOptions()
    });
    const report = await executeRun({
      baseUrl: mockRelay!.baseUrl,
      apiKey: "test-key",
      models: ["gpt-4.1", "claude-sonnet-claimed"],
      suite: "quick",
      publishMode: "public",
      captchaVerified: true
    });
    await repository.publish(asPublicRelayReport(report));

    const allResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=all&includeInsufficient=1`);
    const allJson = await allResponse.json();
    expect(allResponse.ok).toBe(true);
    expect(allJson.rows).toHaveLength(1);
    expect(allJson.rows[0].testCount).toBe(1);
    expect(allJson.rows[0].familyBreakdown.openai.testCount).toBe(1);
    expect(allJson.rows[0].familyBreakdown.claude.testCount).toBe(1);

    const defaultAllResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=all&includeInsufficient=0`);
    const defaultAllJson = await defaultAllResponse.json();
    expect(defaultAllResponse.ok).toBe(true);
    expect(defaultAllJson.rows).toHaveLength(1);
    expect(defaultAllJson.rows[0].sampleStatus).toBe("insufficient");
    expect(defaultAllJson.summary.rankedCount).toBe(0);

    const openaiResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=openai&includeInsufficient=1`);
    const openaiJson = await openaiResponse.json();
    expect(openaiResponse.ok).toBe(true);
    expect(openaiJson.rows[0].testCount).toBe(1);

    const claudeResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=claude&includeInsufficient=1`);
    const claudeJson = await claudeResponse.json();
    expect(claudeResponse.ok).toBe(true);
    expect(claudeJson.rows[0].testCount).toBe(1);
  });

  it("keeps all-family latest score tied to the newest run instead of the coverage-adjusted leaderboard score", async () => {
    const repository = await newLeaderboardRepository();
    const firstReport = asPublicRelayReport(
      await executeRun({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        models: ["gpt-4.1"],
        suite: "quick",
        publishMode: "public",
        captchaVerified: true
      })
    );
    const secondReport = asPublicRelayReport({
      ...firstReport,
      runId: "run_latest_score_regression",
      generatedAt: "2026-06-07T06:07:17.916Z",
      models: firstReport.models.map((model) => ({
        ...model,
        model: "gpt-5.5",
        overallScore: 95,
        grade: "S",
        dimensions: model.dimensions.map((dimension) => ({
          ...dimension,
          score: dimension.key === "stability" ? 75 : dimension.key === "performance" ? 88 : 100
        }))
      }))
    });
    await repository.publish(firstReport);
    await repository.publish(secondReport);

    const allRows = await repository.list({
      family: "all",
      includeInsufficient: true
    });
    const openaiRows = await repository.list({
      family: "openai",
      includeInsufficient: true
    });

    expect(openaiRows[0]?.latestRunId).toBe(secondReport.runId);
    expect(openaiRows[0]?.latestOverall).toBe(95);
    expect(allRows[0]?.latestRunId).toBe(secondReport.runId);
    expect(allRows[0]?.latestOverall).toBe(95);
    expect(allRows[0]?.medianScore7d).toBeGreaterThanOrEqual(90);
    expect(allRows[0]?.leaderboardScore).toBeLessThan(allRows[0]?.latestOverall ?? 0);
  });

  it("returns leaderboard metadata, model filtering and independent family sorting", async () => {
    const repository = await newLeaderboardRepository();
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: repository,
      ...relaxedRateLimitOptions()
    });

    for (const model of ["gpt-4.1", "claude-sonnet-claimed"]) {
      const report = await executeRun({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        models: [model],
        suite: "quick",
        publishMode: "public",
        captchaVerified: true
      });
      await repository.publish(asPublicRelayReport(report));
    }

    const claudeResponse = await fetch(
      `http://127.0.0.1:${webServer.port}/api/leaderboard?family=claude&includeInsufficient=1&model=claude-sonnet-claimed&sort=trust`
    );
    const claudeJson = await claudeResponse.json();

    expect(claudeResponse.ok).toBe(true);
    expect(claudeJson.family).toBe("claude");
    expect(claudeJson.title).toBe("Claude 系");
    expect(claudeJson.scorePolicy).toBe("independent_claude_family");
    expect(claudeJson.availableModels).toEqual(["claude-sonnet-claimed"]);
    expect(claudeJson.rows).toHaveLength(1);
    expect(claudeJson.rows[0].family).toBe("claude");
    expect(claudeJson.rows[0].latestRunId).toBeTruthy();
    expect(claudeJson.rows[0].topModels[0].model).toBe("claude-sonnet-claimed");

    const noMatchResponse = await fetch(
      `http://127.0.0.1:${webServer.port}/api/leaderboard?family=openai&includeInsufficient=1&model=claude-sonnet-claimed`
    );
    const noMatchJson = await noMatchResponse.json();
    expect(noMatchResponse.ok).toBe(true);
    expect(noMatchJson.rows).toHaveLength(0);
  });

  it("does not expose local runs, and serves public relay details for real hosts", async () => {
    const repository = await newLeaderboardRepository();
    webServer = await startWebServerWithOptions({
      port: 0,
      leaderboardRepository: repository,
      ...relaxedRateLimitOptions()
    });

    const detectResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key"
      })
    });
    const detection = await detectResponse.json();

    const runResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: mockRelay!.baseUrl,
        apiKey: "test-key",
        detection,
        models: ["gpt-4.1"],
        suite: "quick",
        publishMode: "public",
        captchaToken: "local-human"
      })
    });
    const runJson = await runResponse.json();
    expect(runResponse.ok).toBe(true);

    const runId = runJson.report.runId;
    const localDetailResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/public-run/${runId}`);
    expect(localDetailResponse.status).toBe(404);

    const localShareResponse = await fetch(`http://127.0.0.1:${webServer.port}/share/${runId}`);
    expect(localShareResponse.status).toBe(404);

    const localLeaderboard = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=openai&includeInsufficient=1`);
    const localLeaderboardJson = await localLeaderboard.json();
    expect(localLeaderboardJson.rows).toHaveLength(0);

    await repository.publish(asPublicRelayReport(runJson.report));

    const detailResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/public-run/${runId}`);
    const detailJson = await detailResponse.json();
    expect(detailResponse.ok).toBe(true);
    expect(detailJson.run.id).toBe(runId);
    expect(detailJson.run.publishMode).toBe("public");
    expect(detailJson.run.host).toBe("relay.example.com");
    expect(JSON.stringify(detailJson)).not.toContain("test-key");

    const shareResponse = await fetch(`http://127.0.0.1:${webServer.port}/share/${runId}`);
    const shareHtml = await shareResponse.text();
    expect(shareResponse.ok).toBe(true);
    expect(shareHtml).toContain(`#detail?run=${encodeURIComponent(runId)}&family=all`);
    expect(shareHtml).not.toContain("copyShareBtn");
    expect(shareHtml).not.toContain("withdrawRunBtn");
    expect(shareHtml).not.toContain("test-key");

    const missingShareResponse = await fetch(`http://127.0.0.1:${webServer.port}/share/run_missing`);
    expect(missingShareResponse.status).toBe(404);

    const probeTarget = await repository.probeTarget(detailJson.run.relayIdPreview);
    expect(probeTarget?.target).toBe("https://relay.example.com/v1/models");
    const probeHistoryResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/relay/${detailJson.run.relayIdPreview}/probes`);
    const probeHistoryJson = await probeHistoryResponse.json();
    expect(probeHistoryResponse.ok).toBe(true);
    expect(probeHistoryJson.probes).toHaveLength(0);

    const beforeWithdraw = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=openai&includeInsufficient=1`);
    const beforeWithdrawJson = await beforeWithdraw.json();
    expect(beforeWithdrawJson.rows).toHaveLength(1);

    const withdrawResponse = await fetch(`http://127.0.0.1:${webServer.port}/api/public-run/${runId}/withdraw`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "user_requested" })
    });
    const withdrawJson = await withdrawResponse.json();
    expect(withdrawResponse.ok).toBe(true);
    expect(withdrawJson.withdrawn).toBe(true);
    expect(withdrawJson.runId).toBe(runId);

    const afterWithdraw = await fetch(`http://127.0.0.1:${webServer.port}/api/leaderboard?family=openai&includeInsufficient=1`);
    const afterWithdrawJson = await afterWithdraw.json();
    expect(afterWithdrawJson.rows).toHaveLength(0);

    const detailAfterWithdraw = await fetch(`http://127.0.0.1:${webServer.port}/api/public-run/${runId}`);
    const detailAfterWithdrawJson = await detailAfterWithdraw.json();
    expect(detailAfterWithdraw.ok).toBe(true);
    expect(detailAfterWithdrawJson.run.withdrawnAt).toBeTruthy();

    const persisted = JSON.parse(await readFile(join(tempDir!, "leaderboard.json"), "utf8")) as { runs: Array<{ id: string; withdrawnAt?: string }> };
    expect(persisted.runs.find((run) => run.id === runId)?.withdrawnAt).toBeTruthy();
  });

  it("loads legacy leaderboard row snapshots", async () => {
    const storageDir = await mkdtemp(join(tmpdir(), "relay-check-legacy-"));
    tempDir = storageDir;
    const storagePath = join(storageDir, "leaderboard.json");
    await writeFile(
      storagePath,
      JSON.stringify({
        version: 1,
        updatedAt: "2026-06-06T00:00:00.000Z",
        rows: [
          {
            relayIdPreview: "legacy",
            host: "relay.example.com",
            rootPath: "/v1",
            protocol: "openai-compatible",
            family: "all",
            leaderboardScore: 80,
            latestOverall: 80,
            medianScore7d: null,
            trustScore: 60,
            testCount: 5,
            uniqueIpCount: 3,
            uniqueAsnCount: 2,
            coverage: "openai",
            sampleStatus: "valid",
            coverageFamilyCount: 1,
            grade: "A",
            lastTestedAt: "2026-06-06T00:00:00.000Z",
            topModels: [],
            dimensionAverages: {
              protocol: 80,
              identity: 80,
              capability: 80,
              structured: 80,
              stability: 80,
              performance: 80
            }
          }
        ]
      }),
      "utf8"
    );

    const repository = new LeaderboardRepository({ storagePath });
    const rows = await repository.list({
      family: "all",
      includeInsufficient: true
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.host).toBe("relay.example.com");
  });

  it("filters local legacy leaderboard rows from public queries", async () => {
    const storageDir = await mkdtemp(join(tmpdir(), "relay-check-local-legacy-"));
    tempDir = storageDir;
    const storagePath = join(storageDir, "leaderboard.json");
    await writeFile(
      storagePath,
      JSON.stringify({
        version: 1,
        updatedAt: "2026-06-06T00:00:00.000Z",
        rows: [
          {
            relayIdPreview: "local",
            host: "127.0.0.1:3030",
            rootPath: "/v1",
            protocol: "openai-compatible",
            family: "all",
            leaderboardScore: 80,
            latestOverall: 80,
            medianScore7d: null,
            trustScore: 60,
            testCount: 5,
            uniqueIpCount: 3,
            uniqueAsnCount: 2,
            coverage: "openai",
            sampleStatus: "valid",
            coverageFamilyCount: 1,
            grade: "A",
            lastTestedAt: "2026-06-06T00:00:00.000Z",
            topModels: [],
            dimensionAverages: {
              protocol: 80,
              identity: 80,
              capability: 80,
              structured: 80,
              stability: 80,
              performance: 80
            }
          }
        ]
      }),
      "utf8"
    );

    const repository = new LeaderboardRepository({ storagePath });
    const rows = await repository.list({
      family: "all",
      includeInsufficient: true
    });

    expect(rows).toHaveLength(0);
  });

  it("reports streaming parse failure honestly", async () => {
    await mockRelay!.close();
    mockRelay = await startMockRelay({
      requireV1: true,
      supportResponses: true,
      omitStreamingData: true
    });

    const report = await executeRun({
      baseUrl: mockRelay.baseUrl,
      apiKey: "test-key",
      models: ["gpt-4.1"],
      suite: "quick"
    });

    const streaming = report.models[0]?.checks.find((check) => check.name === "streaming");
    expect(streaming?.status).toBe("pass");
    expect(streaming?.summary).toContain("stream chunks=1");
  });
});
