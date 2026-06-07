import { randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";

import type { RelayProbeResult } from "./types.js";
import { clipText } from "./utils.js";

interface ProbeAttempt {
  ok: boolean;
  ip?: string;
  httpStatus?: number;
  dnsMs?: number;
  tcpMs?: number;
  tlsMs?: number;
  ttfbMs?: number;
  totalMs?: number;
  error?: string;
}

export interface ProbeOptions {
  attempts?: number;
  timeoutMs?: number;
  now?: () => Date;
}

function assertProbeTarget(target: string): URL {
  const url = new URL(target);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("只支持 http/https 测速目标。");
  }
  url.hash = "";
  url.search = "";
  return url;
}

async function probeOnce(target: URL, timeoutMs: number): Promise<ProbeAttempt> {
  const started = performance.now();
  let lookupAt = started;
  let connectAt = started;
  let ip: string | undefined;
  let dnsMs: number | undefined;
  let tcpMs: number | undefined;
  let tlsMs: number | undefined;

  return new Promise<ProbeAttempt>((resolve) => {
    const client = target.protocol === "https:" ? https : http;
    const request = client.request(
      target,
      {
        method: "GET",
        timeout: timeoutMs,
        headers: {
          "user-agent": "relay-check-probe/0.1",
          accept: "application/json,text/plain,*/*"
        }
      },
      (response) => {
        const firstByteAt = performance.now();
        response.resume();
        response.on("end", () => {
          resolve({
            ok: true,
            ip,
            httpStatus: response.statusCode,
            dnsMs,
            tcpMs,
            tlsMs,
            ttfbMs: Math.round(firstByteAt - started),
            totalMs: Math.round(performance.now() - started)
          });
        });
      }
    );

    request.on("socket", (socket) => {
      socket.once("lookup", (_error, address) => {
        lookupAt = performance.now();
        ip = typeof address === "string" ? address : undefined;
        dnsMs = Math.round(lookupAt - started);
      });
      socket.once("connect", () => {
        const connected = performance.now();
        connectAt = connected;
        tcpMs = Math.round(connected - lookupAt);
        if (dnsMs === undefined) {
          dnsMs = 0;
        }
      });
      socket.once("secureConnect", () => {
        tlsMs = Math.round(performance.now() - connectAt);
      });
    });

    request.on("timeout", () => {
      request.destroy(new Error("probe timeout"));
    });

    request.on("error", (error) => {
      resolve({
        ok: false,
        ip,
        dnsMs,
        tcpMs,
        tlsMs,
        totalMs: Math.round(performance.now() - started),
        error: clipText(error.message, 160)
      });
    });

    request.end();
  });
}

function bestAttempt(attempts: ProbeAttempt[]): ProbeAttempt {
  const successful = attempts.filter((attempt) => attempt.ok && typeof attempt.totalMs === "number");
  const candidates = successful.length ? successful : attempts;
  return [...candidates].sort((left, right) => (left.totalMs ?? Number.MAX_SAFE_INTEGER) - (right.totalMs ?? Number.MAX_SAFE_INTEGER))[0]!;
}

export async function probeRelayTarget(
  input: {
    relayIdPreview: string;
    target: string;
  },
  options: ProbeOptions = {}
): Promise<RelayProbeResult> {
  const target = assertProbeTarget(input.target);
  const attempts = Math.max(1, Math.min(5, options.attempts ?? 3));
  const timeoutMs = Math.max(500, Math.min(15_000, options.timeoutMs ?? 5_000));
  const results: ProbeAttempt[] = [];
  for (let index = 0; index < attempts; index += 1) {
    results.push(await probeOnce(target, timeoutMs));
  }
  const best = bestAttempt(results);

  return {
    id: `probe_${randomUUID()}`,
    relayIdPreview: input.relayIdPreview,
    probedAt: (options.now ?? (() => new Date()))().toISOString(),
    probeNode: "local",
    target: target.toString(),
    ok: best.ok,
    ip: best.ip,
    httpStatus: best.httpStatus,
    dnsMs: best.dnsMs,
    tcpMs: best.tcpMs,
    tlsMs: best.tlsMs,
    ttfbMs: best.ttfbMs,
    totalMs: best.totalMs,
    attempts,
    error: best.error
  };
}
