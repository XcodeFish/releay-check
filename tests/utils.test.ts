import { describe, expect, it } from "vitest";

import { TurnstileVerifier } from "../src/core/captcha.js";
import { redactInObject, redactSecret } from "../src/core/redaction.js";
import { deriveModelResult } from "../src/core/scoring.js";
import { candidateBaseUrls, canonicalizeResolvedBaseUrl, groupModelName, maskApiKey, modelFamily, estimateSuite, isLocalRelayHost } from "../src/core/utils.js";

describe("utils", () => {
  it("appends /v1 when missing", () => {
    expect(candidateBaseUrls("https://relay.example.com")).toEqual([
      "https://relay.example.com",
      "https://relay.example.com/v1"
    ]);
  });

  it("masks api key", () => {
    expect(maskApiKey("sk-abcdef123456")).toBe("sk-***56");
  });

  it("redacts secrets in strings and nested objects", () => {
    expect(redactSecret("Authorization: Bearer sk-abcdef123456")).toBe("Authorization: [REDACTED]");
    const redacted = redactInObject({
      apiKey: "sk-abcdef123456",
      headers: {
        authorization: "Bearer sk-abcdef123456",
        "content-type": "application/json"
      },
      evidence: ["safe", "token sk-or-v1secretvalue"],
      model: "gpt-4.1"
    });

    expect(redacted).toEqual({
      apiKey: "[REDACTED]",
      headers: {
        authorization: "[REDACTED]",
        "content-type": "application/json"
      },
      evidence: ["safe", "token [REDACTED]"],
      model: "gpt-4.1"
    });
  });

  it("does not redact structural result keys", () => {
    const redacted = redactInObject({
      dimensions: [{ key: "protocol", score: 92 }],
      apiKey: "sk-abcdef123456",
      authorization: "Bearer sk-abcdef123456"
    });

    expect(redacted).toEqual({
      dimensions: [{ key: "protocol", score: 92 }],
      apiKey: "[REDACTED]",
      authorization: "[REDACTED]"
    });
  });

  it("groups model names", () => {
    expect(groupModelName("gpt-4.1")).toBe("OpenAI-like");
    expect(modelFamily("gpt-4.1")).toBe("openai");
    expect(groupModelName("claude-3-7-sonnet")).toBe("Claude-like");
    expect(modelFamily("claude-3-7-sonnet")).toBe("claude");
    expect(groupModelName("premium-model")).toBe("Unknown/custom");
    expect(modelFamily("premium-model")).toBe("unknown");
  });

  it("canonicalizes resolved base url for leaderboard matching", () => {
    expect(canonicalizeResolvedBaseUrl("https://Relay.Example.com:443/v1/?x=1#frag")).toEqual({
      canonicalBaseUrl: "https://relay.example.com/v1",
      canonicalHost: "relay.example.com",
      canonicalRootPath: "/v1"
    });
  });

  it("identifies development relay hosts", () => {
    expect(isLocalRelayHost("localhost:3030")).toBe(true);
    expect(isLocalRelayHost("127.0.0.1:3030")).toBe(true);
    expect(isLocalRelayHost("[::1]:3030")).toBe(true);
    expect(isLocalRelayHost("relay.example.com")).toBe(false);
  });

  it("uses v4 request estimates", () => {
    expect(estimateSuite("quick", 3).requests).toBe(66);
    expect(estimateSuite("standard", 3).requests).toBe(105);
    expect(estimateSuite("deep", 2).requests).toBe(124);
    expect(estimateSuite("agent", 2).requests).toBe(56);
  });

  it("derives scores from checks", () => {
    const result = deriveModelResult("gpt-4.1", [
      { name: "models", status: "pass", summary: "ok" },
      { name: "basic_chat", status: "pass", latencyMs: 500, summary: "ok" },
      { name: "streaming", status: "pass", latencyMs: 600, summary: "ok" },
      { name: "json_mode", status: "warn", latencyMs: 800, summary: "warn" },
      { name: "stability_1", status: "pass", latencyMs: 900, summary: "ok" }
    ]);
    expect(result.dimensions).toHaveLength(6);
    expect(result.overallScore).toBeGreaterThan(0);
    expect(result.protocolScore).toBeGreaterThan(80);
    expect(result.overallStatus).toBe("warn");
  });

  it("does not treat dimensions missing from quick as identity risk", () => {
    const result = deriveModelResult("gpt-4.1", [
      { name: "models", status: "pass", summary: "model found in detected catalog" },
      { name: "target_model", status: "pass", summary: "selected model found in detected catalog" },
      { name: "model_name_family", status: "pass", summary: "name_family_guess=OpenAI-like" },
      { name: "alias_risk", status: "pass", summary: "model name has no obvious alias marker" },
      { name: "basic_chat", status: "pass", latencyMs: 120, summary: "ok" },
      { name: "response_shape", status: "pass", latencyMs: 120, summary: "shape ok" },
      { name: "streaming", status: "pass", latencyMs: 130, summary: "stream chunks=1" },
      { name: "json_mode", status: "pass", latencyMs: 140, summary: "json ok" },
      { name: "usage_tokens", status: "pass", latencyMs: 120, summary: "usage ok" },
      { name: "latency_profile", status: "pass", latencyMs: 120, summary: "fast" }
    ]);

    expect(result.identityRisk).toBe("low");
    expect(result.stabilityScore).toBe(75);
  });

  it("verifies turnstile with local bypass only when allowed", async () => {
    await expect(new TurnstileVerifier({ allowLocalBypass: true }).verify({ token: "local-human" })).resolves.toBe(true);
    await expect(new TurnstileVerifier({ allowLocalBypass: false }).verify({ token: "local-human" })).resolves.toBe(false);
  });

  it("verifies turnstile through Cloudflare response", async () => {
    const verifier = new TurnstileVerifier({
      allowLocalBypass: false,
      secretKey: "secret",
      fetchImpl: async (_input, init) => {
        expect(String(init?.body)).toContain("secret=secret");
        expect(String(init?.body)).toContain("response=token-ok");
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });

    await expect(verifier.verify({ token: "token-ok", remoteIp: "127.0.0.1" })).resolves.toBe(true);
  });
});
