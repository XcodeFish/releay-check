import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { checkbox, confirm, input, password, select } from "@inquirer/prompts";
import { parse as parseYaml } from "yaml";

import { executeRun } from "../core/app.js";
import { getSuiteSummary } from "../core/runner.js";
import type { ModelOption, RunReport, SuiteName } from "../core/types.js";
import { SUITE_DEFINITIONS, isSuiteName, maskApiKey } from "../core/utils.js";
import { formatTerminalReport } from "../report/format.js";
import { loadLatestReport, saveReport } from "../report/storage.js";

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function renderModels(models: ModelOption[]): string[] {
  return models.map((model) => `${model.id} (${model.group}, family=${model.family})`);
}

function parseCommaList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function chooseModels(models: ModelOption[]): Promise<string[]> {
  if (models.length === 0) {
    throw new Error("未获取到模型列表。普通向导不允许手动输入模型，请检查 Base URL、Key 权限或使用高级命令 relay-check run --models。");
  }

  const selected = await checkbox({
    message: "选择要测试的模型",
    choices: models.map((model) => ({
      name: `${model.id} [${model.group}]`,
      value: model.id
    })),
    required: true
  });
  return selected;
}

async function chooseSuite(): Promise<SuiteName> {
  return select<SuiteName>({
    message: "选择测试档位",
    choices: (Object.entries(SUITE_DEFINITIONS) as Array<[SuiteName, (typeof SUITE_DEFINITIONS)[SuiteName]]>).map(([suite, definition]) => ({
      name: `${suite} - ${definition.description}`,
      value: suite
    }))
  });
}

async function maybeSaveReport(report: RunReport, output?: string): Promise<void> {
  if (!output) {
    return;
  }

  const target = resolve(output);
  const base = target.replace(/\.(json|md)$/i, "");
  const saved = await saveReport(base, report);
  print(`报告已保存: ${saved.jsonPath}`);
  print(`Markdown 已保存: ${saved.markdownPath}`);
}

export async function runWizard(): Promise<void> {
  const baseUrl = await input({
    message: "Base URL"
  });
  const apiKey = await password({
    message: "API Key",
    mask: "*"
  });

  print(`API Key: ${maskApiKey(apiKey)}`);
  print("Detecting protocol...");
  const detection = await executeDetect(baseUrl, apiKey);

  print(`✓ ${detection.protocol} detected`);
  if (detection.warning) {
    print(`提示: ${detection.warning}`);
  }

  print("Fetching models...");
  if (detection.models.length > 0) {
    renderModels(detection.models).forEach((line, index) => print(`${index + 1}. ${line}`));
    print("提示: 模型分组只是 name_family_guess，不等于真实性判断。");
  } else {
    print("未返回模型列表。普通向导不会继续到手动模型输入。");
  }

  if (detection.protocol !== "openai-compatible") {
    print("当前评分套件暂只支持 OpenAI-compatible 运行；Anthropic-compatible 已完成识别，但不会继续执行测试。");
    return;
  }

  const models = await chooseModels(detection.models);
  const suite = await chooseSuite();
  const estimate = getSuiteSummary(suite, models.length);
  print(`预计请求数: ${estimate.requests}`);
  print(`预计 token: ${estimate.tokenEstimate}`);
  print(`预计耗时: ${estimate.durationMinutes} 分钟`);

  if (suite !== "quick") {
    const agreed = await confirm({
      message: `${suite} 档位成本更高，继续吗？`,
      default: true
    });
    if (!agreed) {
      print("已取消。");
      return;
    }
  }

  print("Running...");
  const report = await executeRun({
    baseUrl,
    apiKey,
    models,
    suite,
    detection
  });
  print("Generating report...");
  print(formatTerminalReport(report));

  const save = await confirm({
    message: "是否保存 JSON 和 Markdown 报告？",
    default: false
  });
  if (save) {
    const output = await input({
      message: "保存路径（不带扩展名）",
      default: `./reports/${report.runId}`
    });
    await maybeSaveReport(report, output);
  }
}

async function executeDetect(baseUrl: string, apiKey: string) {
  const { detectOnly } = await import("../core/app.js");
  const detection = await detectOnly({ baseUrl, apiKey });
  if (detection.status === "auth_error") {
    throw new Error("鉴权失败，请检查 API key。");
  }
  return detection;
}

export async function runDirect(options: {
  baseUrl?: string;
  keyEnv?: string;
  models?: string;
  suite?: string;
  out?: string;
  config?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const resolved = await resolveRunOptions(options);
  const apiKey = process.env[resolved.keyEnv];
  if (!apiKey) {
    throw new Error(`环境变量 ${resolved.keyEnv} 未设置。`);
  }

  const models = parseCommaList(resolved.models);
  if (models.length === 0) {
    throw new Error("请通过 --models 提供至少一个模型。");
  }

  const estimate = getSuiteSummary(resolved.suite, models.length);
  print(`预计请求数: ${estimate.requests}`);
  print(`预计 token: ${estimate.tokenEstimate}`);
  print(`预计耗时: ${estimate.durationMinutes} 分钟`);

  const report = await executeRun({
    baseUrl: resolved.baseUrl,
    apiKey,
    models,
    suite: resolved.suite
  }, options.fetchImpl);
  print(formatTerminalReport(report));
  await maybeSaveReport(report, resolved.out);
}

interface ResolvedRunOptions {
  baseUrl: string;
  keyEnv: string;
  models: string;
  suite: SuiteName;
  out?: string;
}

interface RunConfigOptions {
  baseUrl?: string;
  keyEnv?: string;
  models?: string;
  suite?: string;
  out?: string;
}

async function resolveRunOptions(options: {
  baseUrl?: string;
  keyEnv?: string;
  models?: string;
  suite?: string;
  out?: string;
  config?: string;
}): Promise<ResolvedRunOptions> {
  const config = options.config ? await loadRunConfig(options.config) : {};
  const suite = options.suite ?? config.suite ?? "quick";
  if (!isSuiteName(suite)) {
    throw new Error(`未知测试档位 ${suite}，可选: ${Object.keys(SUITE_DEFINITIONS).join(", ")}`);
  }

  const baseUrl = options.baseUrl ?? config.baseUrl;
  const keyEnv = options.keyEnv ?? config.keyEnv;
  const models = options.models ?? config.models;
  if (!baseUrl) {
    throw new Error("请通过 --base-url 或 config.base_url 提供 Relay base URL。");
  }
  if (!keyEnv) {
    throw new Error("请通过 --key-env 或 config.api_key_env 提供 API key 环境变量名。");
  }
  if (!models) {
    throw new Error("请通过 --models 或 config.models 提供模型列表。");
  }

  return {
    baseUrl,
    keyEnv,
    models,
    suite,
    out: options.out ?? config.out
  };
}

async function loadRunConfig(path: string): Promise<RunConfigOptions> {
  const raw = parseYaml(await readFile(resolve(path), "utf8")) as unknown;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("config 必须是 YAML 对象。");
  }
  const record = raw as Record<string, unknown>;
  const models = Array.isArray(record.models) ? record.models.map((model) => String(model)).join(",") : typeof record.models === "string" ? record.models : undefined;
  return {
    baseUrl: typeof record.base_url === "string" ? record.base_url : typeof record.baseUrl === "string" ? record.baseUrl : undefined,
    keyEnv: typeof record.api_key_env === "string" ? record.api_key_env : typeof record.keyEnv === "string" ? record.keyEnv : undefined,
    models,
    suite: typeof record.suite === "string" ? record.suite : undefined,
    out: typeof record.out === "string" ? record.out : undefined
  };
}

export async function showLatestReport(): Promise<void> {
  const report = await loadLatestReport();
  if (!report) {
    print("没有可用的本地报告。请先使用 --out 保存报告。");
    return;
  }
  print(formatTerminalReport(report));
}
