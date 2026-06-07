import type { CapabilityStatus, DimensionResult, ModelRunResult, RunReport } from "../core/types.js";

function statusLabel(status: CapabilityStatus): string {
  if (status === "pass") {
    return "通过";
  }
  if (status === "warn") {
    return "警告";
  }
  return "失败";
}

function riskLabel(risk: ModelRunResult["identityRisk"]): string {
  if (risk === "low") {
    return "低";
  }
  if (risk === "medium") {
    return "中";
  }
  if (risk === "high") {
    return "高";
  }
  return "证据不足";
}

function dimensionLine(dimension: DimensionResult): string {
  return `${dimension.label} ${dimension.score} (${statusLabel(dimension.status)})`;
}

export function formatTerminalReport(report: RunReport): string {
  const lines = [
    `运行 ID: ${report.runId}`,
    `Provider: ${report.provider}`,
    `协议: ${report.protocol}`,
    `Canonical: ${report.canonicalHost}${report.canonicalRootPath || ""}`,
    `测试档位: ${report.suite}`,
    `预计请求数: ${report.estimatedRequests}`,
    `预计 token: ${report.estimatedTokens}`,
    `预计耗时: ${report.estimatedDurationMinutes} 分钟`,
    `发布模式: ${report.publishMode === "public" ? "公开进入天梯" : "私密检测"}`,
    ""
  ];

  for (const model of report.models) {
    lines.push(`模型: ${model.model}`);
    lines.push(`状态: ${statusLabel(model.overallStatus)} | 总分 ${model.overallScore} | 等级 ${model.grade}`);
    lines.push(`模型族猜测: ${model.nameFamilyGuess} | 身份风险: ${riskLabel(model.identityRisk)} | 置信度 ${model.identityConfidence}`);
    lines.push(`六维: ${model.dimensions.map(dimensionLine).join(" | ")}`);
    lines.push(`结论: ${model.verdict}`);
    lines.push("");
  }

  if (report.detection.warning) {
    lines.push(`探测提示: ${report.detection.warning}`);
  }

  return lines.join("\n");
}

export function formatMarkdownReport(report: RunReport): string {
  const lines = [
    `# relay-check 报告`,
    "",
    `- Run ID: ${report.runId}`,
    `- Provider: ${report.provider}`,
    `- Protocol: ${report.protocol}`,
    `- Canonical Base URL: ${report.canonicalBaseUrl}`,
    `- Suite: ${report.suite}`,
    `- Rubric Version: ${report.rubricVersion}`,
    `- Generated At: ${report.generatedAt}`,
    `- Estimated Requests: ${report.estimatedRequests}`,
    `- Estimated Tokens: ${report.estimatedTokens}`,
    `- Publish Mode: ${report.publishMode}`,
    ""
  ];

  for (const model of report.models) {
    lines.push(`## ${model.model}`);
    lines.push("");
    lines.push(`- Overall: ${model.overallStatus}`);
    lines.push(`- Overall Score: ${model.overallScore}`);
    lines.push(`- Grade: ${model.grade}`);
    lines.push(`- Name Family Guess: ${model.nameFamilyGuess}`);
    lines.push(`- Identity Risk: ${model.identityRisk}`);
    lines.push(`- Identity Confidence: ${model.identityConfidence}`);
    lines.push(`- Verdict: ${model.verdict}`);
    lines.push("");
    lines.push("### 六维评分");
    lines.push("");
    lines.push("| Dimension | Score | Status | Weight | Summary |");
    lines.push("| --- | ---: | --- | ---: | --- |");
    for (const dimension of model.dimensions) {
      lines.push(
        `| ${dimension.label} | ${dimension.score} | ${dimension.status} | ${Math.round(dimension.weight * 100)}% | ${dimension.summary.replace(/\|/g, "\\|")} |`
      );
    }
    lines.push("");
    lines.push("### 子检测 Evidence");
    lines.push("");
    lines.push("| Check | Dimension | Status | Latency | Summary |");
    lines.push("| --- | --- | --- | ---: | --- |");
    for (const check of model.checks) {
      lines.push(
        `| ${check.name} | ${check.dimension ?? "-"} | ${check.status} | ${check.latencyMs ?? "-"} | ${check.summary.replace(/\|/g, "\\|")} |`
      );
    }
    lines.push("");
  }

  lines.push("## Detection");
  lines.push("");
  for (const evidence of report.detection.evidence) {
    lines.push(`- ${evidence.step}: ${evidence.url} -> ${evidence.statusCode ?? "-"} ${evidence.summary}`);
  }
  if (report.detection.warning) {
    lines.push(`- Warning: ${report.detection.warning}`);
  }

  if (report.leaderboardCandidate) {
    lines.push("");
    lines.push("## Leaderboard Candidate");
    lines.push("");
    lines.push(`- Relay ID Preview: ${report.leaderboardCandidate.relayIdPreview}`);
    for (const family of report.leaderboardCandidate.familyScores) {
      lines.push(`- ${family.family}: score=${family.score}, trust=${family.trustScore}, sample=${family.sampleStatus}, coverage=${family.coverage}`);
    }
  }

  return lines.join("\n");
}
