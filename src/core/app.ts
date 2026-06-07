import type { DetectionResult, RunReport, RunSpec, SuiteName } from "./types.js";
import { detectRelayEndpoint } from "./detection.js";
import { runSuite, type RunProgressHandler } from "./runner.js";

export interface DetectInput {
  baseUrl: string;
  apiKey: string;
}

export interface RunInput extends DetectInput {
  runId?: string;
  models: string[];
  suite: SuiteName;
  detection?: DetectionResult;
  publishMode?: "private" | "public";
  captchaVerified?: boolean;
  onProgress?: RunProgressHandler;
}

export async function detectOnly(input: DetectInput, fetchImpl?: typeof fetch): Promise<DetectionResult> {
  return detectRelayEndpoint({
    ...input,
    fetchImpl
  });
}

export async function executeRun(input: RunInput, fetchImpl?: typeof fetch): Promise<RunReport> {
  const detection = input.detection ?? (await detectOnly(input, fetchImpl));
  if (detection.status === "auth_error") {
    throw new Error("鉴权失败，请检查 API key。");
  }
  if (detection.protocol !== "openai-compatible") {
    throw new Error(detection.warning ?? "未能确认 OpenAI-compatible endpoint。");
  }

  const spec: RunSpec = {
    runId: input.runId,
    baseUrl: detection.resolvedBaseUrl,
    apiKey: input.apiKey,
    models: input.models,
    suite: input.suite,
    publishMode: input.publishMode ?? "private",
    captchaVerified: input.captchaVerified ?? false
  };

  return runSuite({
    detection,
    spec,
    fetchImpl,
    onProgress: input.onProgress
  });
}
