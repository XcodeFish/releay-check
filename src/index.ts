#!/usr/bin/env node

import { Command } from "commander";

import { runDirect, runWizard, showLatestReport } from "./cli/commands.js";
import { startWebServer } from "./web/server.js";

const program = new Command();

program.name("relay-check").description("Relay compatibility checker for OpenAI and Anthropic-compatible endpoints").version("0.1.0");

program
  .command("wizard")
  .description("交互式检测向导")
  .action(async () => {
    await runWizard();
  });

program
  .command("run")
  .description("使用命令行参数执行测试")
  .option("--base-url <url>", "Relay base URL")
  .option("--key-env <env>", "API key environment variable name")
  .option("--models <models>", "Comma-separated model names")
  .option("--suite <suite>", "quick, standard, deep, or agent", "quick")
  .option("--config <path>", "YAML config file for advanced/CI runs")
  .option("--out <path>", "Save report to path without extension")
  .action(async (options: { baseUrl?: string; keyEnv?: string; models?: string; suite?: string; config?: string; out?: string }) => {
    await runDirect(options);
  });

program
  .command("web")
  .description("启动本地 Web UI")
  .option("--port <port>", "Port to listen on", "3030")
  .action(async (options: { port: string }) => {
    const server = await startWebServer(Number(options.port));
    process.stdout.write(`relay-check web running at http://127.0.0.1:${server.port}\n`);
  });

program
  .command("report")
  .description("查看本地保存报告")
  .argument("<target>", "currently supports latest")
  .action(async (target: string) => {
    if (target !== "latest") {
      throw new Error("目前只支持 relay-check report latest");
    }
    await showLatestReport();
  });

async function main(): Promise<void> {
  if (process.argv.length <= 2) {
    await runWizard();
    return;
  }
  await program.parseAsync(process.argv);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
