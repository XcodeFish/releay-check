import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { RunReport } from "../core/types.js";
import { formatMarkdownReport } from "./format.js";

export interface SaveReportResult {
  jsonPath: string;
  markdownPath: string;
}

const INDEX_PATH = ".relay-check/latest.json";

export async function saveReport(outputBase: string, report: RunReport): Promise<SaveReportResult> {
  const jsonPath = outputBase.endsWith(".json") ? outputBase : `${outputBase}.json`;
  const markdownPath = outputBase.endsWith(".md") ? outputBase : `${outputBase}.md`;
  await mkdir(dirname(jsonPath), { recursive: true });
  await mkdir(dirname(markdownPath), { recursive: true });

  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(markdownPath, `${formatMarkdownReport(report)}\n`, "utf8");

  await mkdir(dirname(INDEX_PATH), { recursive: true });
  await writeFile(INDEX_PATH, JSON.stringify({ jsonPath, markdownPath }, null, 2), "utf8");

  return {
    jsonPath,
    markdownPath
  };
}

export async function loadLatestReport(): Promise<RunReport | null> {
  try {
    const index = JSON.parse(await readFile(INDEX_PATH, "utf8")) as { jsonPath?: string };
    if (!index.jsonPath) {
      return null;
    }
    return JSON.parse(await readFile(index.jsonPath, "utf8")) as RunReport;
  } catch {
    return null;
  }
}
