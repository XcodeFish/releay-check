import { createServer } from "node:http";

import { detectOnly, executeRun } from "../core/app.js";
import { defaultCaptchaVerifier, type CaptchaVerifier } from "../core/captcha.js";
import { defaultLeaderboardRepository, type LeaderboardRepository } from "../core/leaderboard.js";
import { defaultOfficialStatusService, type OfficialStatusProvider } from "../core/officialStatus.js";
import { probeRelayTarget } from "../core/probe.js";
import { redactInObject } from "../core/redaction.js";
import { RunJobStore, type RunJobEvent } from "../core/runJobs.js";
import type { DetectionResult, SuiteName } from "../core/types.js";
import { getSuiteSummary } from "../core/runner.js";
import { isSuiteName } from "../core/utils.js";
import { formatMarkdownReport, formatTerminalReport } from "../report/format.js";
import { htmlPage } from "./page.js";
import { DEFAULT_RATE_LIMITS, defaultRateLimiter, type RateLimitRule, type TokenBucketRateLimiter } from "./rateLimit.js";

async function readJsonBody(request: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function sendJson(response: import("node:http").ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(redactInObject(payload)));
}

function clientIp(request: import("node:http").IncomingMessage): string {
  const forwardedFor = request.headers["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }
  return request.socket.remoteAddress ?? "unknown";
}

function sendRateLimited(response: import("node:http").ServerResponse, retryAfterMs: number): void {
  response.writeHead(429, {
    "content-type": "application/json; charset=utf-8",
    "retry-after": String(Math.max(1, Math.ceil(retryAfterMs / 1000)))
  });
  response.end(
    JSON.stringify({
      error: "请求过于频繁，请稍后再试。",
      retryAfterMs
    })
  );
}

function sendSseEvent(response: import("node:http").ServerResponse, event: RunJobEvent): void {
  response.write(`event: ${event.event}\n`);
  response.write(`data: ${JSON.stringify(redactInObject(event.data))}\n\n`);
}

function runIdFromPath(pathname: string, suffix = ""): string | null {
  const prefix = "/api/run/";
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  if (suffix && !pathname.endsWith(suffix)) {
    return null;
  }
  return pathname.slice(prefix.length, suffix ? -suffix.length : undefined);
}

function publicRunIdFromPath(pathname: string, suffix = ""): string | null {
  const prefix = "/api/public-run/";
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  if (suffix && !pathname.endsWith(suffix)) {
    return null;
  }
  return pathname.slice(prefix.length, suffix ? -suffix.length : undefined);
}

function relayIdFromPath(pathname: string, suffix = ""): string | null {
  const prefix = "/api/relay/";
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  if (suffix && !pathname.endsWith(suffix)) {
    return null;
  }
  return pathname.slice(prefix.length, suffix ? -suffix.length : undefined);
}

function shareRunIdFromPath(pathname: string): string | null {
  const prefix = "/share/";
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  const runId = pathname.slice(prefix.length);
  return runId ? runId : null;
}

function parseSuite(value: unknown): SuiteName {
  return isSuiteName(value) ? value : "quick";
}

function runRateLimitKeys(input: { ip: string; baseUrl: string; publishMode: "private" | "public" }): {
  ip: string;
  baseUrl: string;
} {
  return {
    ip: `run:${input.publishMode}:ip:${input.ip}`,
    baseUrl: `run:${input.publishMode}:baseUrl:${input.baseUrl}`
  };
}

function checkRunRateLimit(
  response: import("node:http").ServerResponse,
  rateLimiter: TokenBucketRateLimiter,
  rateLimits: Record<keyof typeof DEFAULT_RATE_LIMITS, RateLimitRule>,
  input: { ip: string; baseUrl: string; publishMode: "private" | "public" }
): boolean {
  const keys = runRateLimitKeys(input);
  const ipRate = rateLimiter.check(keys.ip, rateLimits.runByIp);
  if (!ipRate.allowed) {
    sendRateLimited(response, ipRate.retryAfterMs);
    return false;
  }
  const baseUrlRate = rateLimiter.check(keys.baseUrl, rateLimits.runByBaseUrl);
  if (!baseUrlRate.allowed) {
    sendRateLimited(response, baseUrlRate.retryAfterMs);
    return false;
  }
  return true;
}

function consumeRunRateLimit(
  rateLimiter: TokenBucketRateLimiter,
  rateLimits: Record<keyof typeof DEFAULT_RATE_LIMITS, RateLimitRule>,
  input: { ip: string; baseUrl: string; publishMode: "private" | "public" }
): void {
  const keys = runRateLimitKeys(input);
  rateLimiter.take(keys.ip, rateLimits.runByIp);
  rateLimiter.take(keys.baseUrl, rateLimits.runByBaseUrl);
}

export async function startWebServer(port = 3030): Promise<{ port: number; close: () => Promise<void> }> {
  return startWebServerWithOptions({ port });
}

export async function startWebServerWithOptions(options: {
  port?: number;
  leaderboardRepository?: LeaderboardRepository;
  officialStatusService?: OfficialStatusProvider;
  captchaVerifier?: CaptchaVerifier;
  rateLimiter?: TokenBucketRateLimiter;
  rateLimits?: Partial<typeof DEFAULT_RATE_LIMITS>;
} = {}): Promise<{ port: number; close: () => Promise<void> }> {
  const port = options.port ?? 3030;
  const leaderboardRepository = options.leaderboardRepository ?? defaultLeaderboardRepository;
  const officialStatusService = options.officialStatusService ?? defaultOfficialStatusService;
  const captchaVerifier = options.captchaVerifier ?? defaultCaptchaVerifier;
  const rateLimiter = options.rateLimiter ?? defaultRateLimiter;
  const runJobs = new RunJobStore({
    leaderboardRepository
  });
  const rateLimits: Record<keyof typeof DEFAULT_RATE_LIMITS, RateLimitRule> = {
    ...DEFAULT_RATE_LIMITS,
    ...options.rateLimits
  };
  await leaderboardRepository.load();

  const server = createServer(async (request, response) => {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");

    if ((request.method === "GET" || request.method === "HEAD") && requestUrl.pathname === "/") {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store"
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      response.end(htmlPage());
      return;
    }

    const shareRunId = shareRunIdFromPath(requestUrl.pathname);
    if ((request.method === "GET" || request.method === "HEAD") && shareRunId) {
      const runId = decodeURIComponent(shareRunId);
      const publicDetail = await leaderboardRepository.publicRunDetail(runId);
      if (!publicDetail) {
        response.writeHead(404, {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        });
        response.end("公开分享不存在。");
        return;
      }
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store"
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      response.end(htmlPage({ initialHash: `#detail?run=${encodeURIComponent(runId)}&family=all` }));
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/detect") {
      try {
        const ip = clientIp(request);
        const rate = rateLimiter.take(`detect:ip:${ip}`, rateLimits.detectByIp);
        if (!rate.allowed) {
          sendRateLimited(response, rate.retryAfterMs);
          return;
        }

        const body = await readJsonBody(request);
        const detection = await detectOnly({
          baseUrl: String(body.baseUrl ?? ""),
          apiKey: String(body.apiKey ?? "")
        });
        sendJson(response, 200, detection as unknown as Record<string, unknown>);
      } catch (error) {
        sendJson(response, 400, {
          error: error instanceof Error ? error.message : "探测失败"
        });
      }
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/run/start") {
      try {
        const body = await readJsonBody(request);
        const ip = clientIp(request);
        const baseUrl = String(body.baseUrl ?? "").trim();
        const captchaToken = String(body.captchaToken ?? "");
        const captchaVerified = await captchaVerifier.verify({ token: captchaToken, remoteIp: request.socket.remoteAddress });
        if (!captchaVerified) {
          sendJson(response, 400, {
            error: "开始检测前需要先完成人机验证。"
          });
          return;
        }

        const models = Array.isArray(body.models) ? body.models.map((model) => String(model)).filter(Boolean) : [];
        if (models.length === 0) {
          sendJson(response, 400, {
            error: "请至少选择 1 个模型。"
          });
          return;
        }

        const suite = parseSuite(body.suite);
        const publishMode: "private" | "public" = body.publishMode === "private" ? "private" : "public";
        const rateInput = { ip, baseUrl, publishMode };
        if (!checkRunRateLimit(response, rateLimiter, rateLimits, rateInput)) {
          return;
        }
        consumeRunRateLimit(rateLimiter, rateLimits, rateInput);
        const detection = body.detection && typeof body.detection === "object" ? (body.detection as DetectionResult) : undefined;
        const snapshot = runJobs.start({
          baseUrl,
          apiKey: String(body.apiKey ?? ""),
          detection,
          models,
          suite,
          publishMode,
          captchaVerified
        });
        sendJson(response, 202, {
          runId: snapshot.runId,
          sseUrl: `/api/run/${snapshot.runId}/stream`,
          resultUrl: `/api/run/${snapshot.runId}`,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          snapshot
        });
      } catch (error) {
        sendJson(response, 400, {
          error: error instanceof Error ? error.message : "启动失败"
        });
      }
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/run") {
      try {
        const body = await readJsonBody(request);
        const ip = clientIp(request);
        const baseUrl = String(body.baseUrl ?? "").trim();
        const models = Array.isArray(body.models) ? body.models.map((model) => String(model)) : [];
        const suite = parseSuite(body.suite);
        const publishMode: "private" | "public" = body.publishMode === "private" ? "private" : "public";
        const captchaToken = String(body.captchaToken ?? "");
        const captchaVerified = body.captchaVerified === true || (await captchaVerifier.verify({ token: captchaToken, remoteIp: request.socket.remoteAddress }));
        if (publishMode === "public" && !captchaVerified) {
          sendJson(response, 400, {
            error: "公开上榜需要先完成人机验证。"
          });
          return;
        }
        const rateInput = { ip, baseUrl, publishMode };
        if (!checkRunRateLimit(response, rateLimiter, rateLimits, rateInput)) {
          return;
        }
        consumeRunRateLimit(rateLimiter, rateLimits, rateInput);
        const detection = body.detection && typeof body.detection === "object" ? (body.detection as Parameters<typeof executeRun>[0]["detection"]) : undefined;
        const report = await executeRun({
          baseUrl,
          apiKey: String(body.apiKey ?? ""),
          models,
          suite,
          detection,
          publishMode,
          captchaVerified
        });
        await leaderboardRepository.publish(report);
        sendJson(response, 200, {
          report,
          estimate: getSuiteSummary(suite, models.length),
          terminalReport: formatTerminalReport(report),
          markdownReport: formatMarkdownReport(report)
        });
      } catch (error) {
        sendJson(response, 400, {
          error: error instanceof Error ? error.message : "运行失败"
        });
      }
      return;
    }

    const streamRunId = runIdFromPath(requestUrl.pathname, "/stream");
    if (request.method === "GET" && streamRunId) {
      const snapshot = runJobs.get(streamRunId);
      if (!snapshot) {
        sendJson(response, 404, {
          error: "运行不存在或已过期。"
        });
        return;
      }

      response.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no"
      });
      for (const event of runJobs.getEvents(streamRunId)) {
        sendSseEvent(response, event);
      }
      if (snapshot.status === "done" || snapshot.status === "failed") {
        response.end();
        return;
      }

      const unsubscribe = runJobs.subscribe(streamRunId, (event) => {
        sendSseEvent(response, event);
        if (event.event === "done" || event.event === "error") {
          unsubscribe();
          response.end();
        }
      });
      request.on("close", unsubscribe);
      return;
    }

    const resultRunId = runIdFromPath(requestUrl.pathname);
    if (request.method === "GET" && resultRunId) {
      const snapshot = runJobs.get(resultRunId);
      if (!snapshot) {
        sendJson(response, 404, {
          error: "运行不存在或已过期。"
        });
        return;
      }
      const report = runJobs.getReport(resultRunId);
      sendJson(response, 200, {
        snapshot,
        report,
        terminalReport: report ? formatTerminalReport(report) : undefined,
        markdownReport: report ? formatMarkdownReport(report) : undefined
      });
      return;
    }

    if (request.method === "GET" && requestUrl.pathname === "/api/leaderboard") {
      const family = requestUrl.searchParams.get("family");
      const includeInsufficient = requestUrl.searchParams.get("includeInsufficient") === "1";
      const query = requestUrl.searchParams.get("q") ?? undefined;
      const model = requestUrl.searchParams.get("model");
      const sort = requestUrl.searchParams.get("sort");
      sendJson(response, 200, await leaderboardRepository.query({
          family,
          includeInsufficient,
          query,
          model,
          sort
        }));
      return;
    }

    const relayProbeId = relayIdFromPath(requestUrl.pathname, "/probe");
    if (request.method === "POST" && relayProbeId) {
      const ip = clientIp(request);
      const rate = rateLimiter.take(`probe:ip:${ip}`, rateLimits.probeByIp);
      if (!rate.allowed) {
        sendRateLimited(response, rate.retryAfterMs);
        return;
      }

      const target = await leaderboardRepository.probeTarget(decodeURIComponent(relayProbeId));
      if (!target) {
        sendJson(response, 404, {
          error: "中转站不存在或已撤回。"
        });
        return;
      }
      const probe = await probeRelayTarget(target);
      await leaderboardRepository.addProbe(probe);
      sendJson(response, 200, {
        probe
      });
      return;
    }

    const relayProbesId = relayIdFromPath(requestUrl.pathname, "/probes");
    if (request.method === "GET" && relayProbesId) {
      const limit = Number.parseInt(requestUrl.searchParams.get("limit") ?? "20", 10);
      sendJson(response, 200, {
        probes: await leaderboardRepository.listProbes(decodeURIComponent(relayProbesId), Number.isFinite(limit) ? limit : 20)
      });
      return;
    }

    const publicRunWithdrawId = publicRunIdFromPath(requestUrl.pathname, "/withdraw");
    if (request.method === "POST" && publicRunWithdrawId) {
      const body = await readJsonBody(request);
      const reason = String(body.reason ?? "user_requested").slice(0, 160);
      const withdrawn = await leaderboardRepository.withdrawRun(decodeURIComponent(publicRunWithdrawId), reason);
      if (!withdrawn) {
        sendJson(response, 404, {
          error: "公开运行不存在。"
        });
        return;
      }
      sendJson(response, 200, {
        withdrawn: true,
        runId: withdrawn.id,
        withdrawnAt: withdrawn.withdrawnAt
      });
      return;
    }

    const publicRunId = publicRunIdFromPath(requestUrl.pathname);
    if (request.method === "GET" && publicRunId) {
      const detail = await leaderboardRepository.publicRunDetail(decodeURIComponent(publicRunId));
      if (!detail) {
        sendJson(response, 404, {
          error: "公开运行不存在。"
        });
        return;
      }
      sendJson(response, 200, {
        run: detail
      });
      return;
    }

    if (request.method === "GET" && requestUrl.pathname === "/api/official") {
      sendJson(response, 200, {
        providers: await officialStatusService.getProviders()
      });
      return;
    }

    if (request.method === "GET" && requestUrl.pathname === "/api/turnstile-sitekey") {
      sendJson(response, 200, {
        siteKey: process.env.TURNSTILE_SITE_KEY ?? null,
        mode: process.env.TURNSTILE_SITE_KEY ? "turnstile" : "local"
      });
      return;
    }

    response.writeHead(404);
    response.end("Not found");
  });

  const actualPort = await new Promise<number>((resolvePort, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("无法获取本地端口"));
        return;
      }
      resolvePort(address.port);
    });
  });

  return {
    port: actualPort,
    close: async () =>
      new Promise<void>((resolveClose, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolveClose();
        });
      })
  };
}
