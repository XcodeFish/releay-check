export function clientScript(): string {
  return String.raw`
    const state = { detection: null, models: [], selected: new Set(), suite: "quick", publishMode: "public", report: null, markdown: "", family: "all", currentRunId: null, currentRelayId: null, probedRelays: new Set(), captchaMode: "local", captchaToken: "", captchaPassed: false, official: [], officialProvider: "OpenAI", runEvents: [], currentSnapshot: null };
    const SUITES = {
      quick: { requests: 22, input: 4500, output: 1800, duration: "1-2 分钟" },
      standard: { requests: 35, input: 9000, output: 3600, duration: "5-10 分钟" },
      deep: { requests: 62, input: 22000, output: 9000, duration: "10-20 分钟" },
      agent: { requests: 28, input: 12000, output: 5200, duration: "4-8 分钟" }
    };
    const DIMENSIONS = [
      ["protocol", "协议兼容", "models / chat / streaming / response shape"],
      ["identity", "模型声明可信度", "目录声明、名称族猜测、别名风险"],
      ["capability", "核心能力", "基础指令和多轮上下文"],
      ["structured", "结构化与工具调用", "JSON object / JSON schema / tool calling"],
      ["stability", "稳定性 / 路由漂移", "重复请求、偶发失败和限流风险"],
      ["performance", "性能与用量可信度", "延迟、usage token 和请求耗时"]
    ];
    const $ = (id) => document.getElementById(id);
    const h = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
    const dimensionMeta = (key) => DIMENSIONS.find(([dimensionKey]) => dimensionKey === key) || [key, key, ""];

    function setTheme(mode) {
      const next = ["light", "black", "system"].includes(mode) ? mode : "system";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("relay-check-theme", next);
      document.querySelectorAll("[data-theme-choice]").forEach((btn) => btn.classList.toggle("is-active", btn.dataset.themeChoice === next));
    }
    function parseHash() {
      const injectedHash = typeof window.__RELAY_CHECK_INITIAL_HASH__ === "string" ? window.__RELAY_CHECK_INITIAL_HASH__ : "";
      const rawHash = location.hash || injectedHash || "#home";
      const raw = rawHash.slice(1);
      const [route, query = ""] = raw.split("?");
      const params = new URLSearchParams(query);
      return { route, family: params.get("family"), run: params.get("run") };
    }
    function routeHash(route, family, runId) {
      if (route === "detail" && runId) return "#detail?run=" + encodeURIComponent(runId) + "&family=" + encodeURIComponent(family || "all");
      if (route === "detail" && family && family !== "all") return "#detail?family=" + encodeURIComponent(family);
      if (route === "leaderboard" && family && family !== "all") return "#leaderboard?family=" + encodeURIComponent(family);
      return "#" + route;
    }
    function setRoute(route, options = {}) {
      const next = ["home", "leaderboard", "detail", "official"].includes(route) ? route : "home";
      if ((next === "leaderboard" || next === "detail") && ["all", "openai", "claude"].includes(options.family)) {
        state.family = options.family;
      }
      if (next === "detail") state.currentRunId = options.run || null;
      document.querySelectorAll("[data-route]").forEach((panel) => panel.classList.toggle("is-active", panel.dataset.route === next));
      document.querySelectorAll("[data-route-link]").forEach((btn) => btn.classList.toggle("is-active", btn.dataset.routeLink === next));
      syncFamilyControls();
      if (options.updateHash !== false) history.replaceState(null, "", routeHash(next, state.family, state.currentRunId));
      if (next === "leaderboard") loadLeaderboard();
      if (next === "detail" && state.currentRunId) loadPublicRunDetail(state.currentRunId);
      if (next === "official") loadOfficial();
    }
    async function jsonFetch(url, body) {
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "请求失败");
      return json;
    }
    async function getJson(url) {
      const response = await fetch(url);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "请求失败");
      return json;
    }
    function notify(message, tone = "info") {
      const host = $("toastHost");
      if (!host) return;
      const toast = document.createElement("div");
      toast.className = "toast " + (["ok", "warn", "bad", "info"].includes(tone) ? tone : "info");
      toast.innerHTML = '<span class="dot ' + (tone === "bad" ? "bad" : tone === "warn" ? "warn" : "") + '"></span><div><b>' + h(tone === "bad" ? "操作失败" : tone === "ok" ? "已完成" : tone === "warn" ? "请注意" : "提示") + '</b><p>' + h(message) + '</p></div><button type="button" aria-label="关闭">×</button>';
      const close = () => {
        toast.classList.add("is-hiding");
        window.setTimeout(() => toast.remove(), 180);
      };
      toast.querySelector("button")?.addEventListener("click", close);
      host.appendChild(toast);
      window.setTimeout(close, tone === "bad" ? 5200 : 3600);
    }
    function setCaptchaToken(token) {
      state.captchaToken = token || "";
      state.captchaPassed = Boolean(token);
      updateEstimate();
    }
    function loadTurnstileScript() {
      return new Promise((resolve, reject) => {
        if (window.turnstile) { resolve(); return; }
        const existing = document.querySelector('script[data-turnstile]');
        if (existing) {
          existing.addEventListener("load", () => resolve(), { once: true });
          existing.addEventListener("error", () => reject(new Error("Turnstile 加载失败")), { once: true });
          return;
        }
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.turnstile = "true";
        script.addEventListener("load", () => resolve(), { once: true });
        script.addEventListener("error", () => reject(new Error("Turnstile 加载失败")), { once: true });
        document.head.appendChild(script);
      });
    }
    async function renderTurnstile(siteKey) {
      $("localCaptchaControl").classList.add("hidden");
      $("turnstileMount").classList.remove("hidden");
      $("turnstileMount").innerHTML = "";
      setCaptchaToken("");
      await loadTurnstileScript();
      window.turnstile.render("#turnstileMount", {
        sitekey: siteKey,
        callback: (token) => setCaptchaToken(token),
        "expired-callback": () => setCaptchaToken(""),
        "error-callback": () => {
          setCaptchaToken("");
          $("captchaModeText").textContent = "Turnstile 验证失败，请刷新或稍后重试。";
        }
      });
    }
    async function loadCaptchaMode() {
      try {
        const data = await getJson("/api/turnstile-sitekey");
        state.captchaMode = data.mode === "turnstile" && data.siteKey ? "turnstile" : "local";
        if (state.captchaMode === "turnstile") {
          $("captchaModeText").textContent = "Cloudflare Turnstile 验证，Token 只用于本次检测。";
          await renderTurnstile(data.siteKey);
        } else {
          $("captchaModeText").textContent = "开发版本地验证；生产环境配置 TURNSTILE_SITE_KEY。";
          $("localCaptchaControl").classList.remove("hidden");
          $("turnstileMount").classList.add("hidden");
          $("captcha").checked = false;
          setCaptchaToken("");
        }
      } catch {
        $("captchaModeText").textContent = "开发版本地验证";
        $("localCaptchaControl").classList.remove("hidden");
        $("turnstileMount").classList.add("hidden");
        setCaptchaToken("");
      }
    }
    function groupText(group) {
      if (group === "OpenAI-like") return "OpenAI / GPT 系";
      if (group === "Claude-like") return "Claude 系";
      return "未知 / 自定义";
    }
    function riskText(risk) {
      if (risk === "low") return "低";
      if (risk === "medium") return "中";
      if (risk === "high") return "高";
      if (risk === "insufficient") return "证据不足";
      return risk || "--";
    }
    function statusText(status) {
      if (status === "pass") return "通过";
      if (status === "warn") return "警告";
      if (status === "fail") return "失败";
      if (status === "running") return "运行中";
      if (status === "ok") return "正常";
      if (status === "normal") return "正常";
      if (status === "degraded") return "性能下降";
      if (status === "incident") return "故障";
      if (status === "resolved") return "已恢复";
      if (status === "monitoring") return "观察中";
      if (status === "investigating") return "排查中";
      if (status === "low") return "低";
      if (status === "medium") return "中";
      if (status === "high") return "高";
      return status || "--";
    }
    const CHECK_LABELS = {
      models: "模型目录",
      target_model: "目标模型",
      model_name_family: "名称族猜测",
      alias_risk: "别名风险",
      response_shape: "响应结构",
      usage_tokens: "用量返回",
      basic_chat: "基础对话",
      streaming: "流式响应",
      json_mode: "JSON 模式",
      json_schema: "JSON Schema",
      tool_calling: "工具调用",
      multi_turn: "多轮上下文",
      latency_profile: "延迟画像",
      needle_context: "长上下文定位",
      coding_task: "代码任务",
      route_drift: "路由漂移",
      agent_plan_json: "Agent 计划 JSON",
      shell_output_reasoning: "终端输出理解",
      patch_generation: "补丁生成"
    };
    function checkLabel(name) {
      if (String(name || "").startsWith("stability_")) return "稳定性复测 " + String(name).slice("stability_".length);
      return CHECK_LABELS[name] || name || "--";
    }
    function summaryText(check) {
      const summary = String(check?.summary || "");
      if (summary === "model found in detected catalog") return "选中模型存在于探测到的模型目录。";
      if (summary === "selected model found in detected catalog") return "目标模型存在于探测目录。";
      if (summary.startsWith("name_family_guess=")) return summary.replace("name_family_guess=", "名称族猜测：").replace("; this is a name-based guess, not proof of authenticity", "；这是基于名称的判断，不代表真实性证明。");
      if (summary === "model name has no obvious alias marker") return "模型名称没有明显别名伪装标记。";
      if (summary === "basic chat ok") return "基础对话可用。";
      if (summary === "choices[0].message present") return "响应结构包含 choices[0].message。";
      if (summary.startsWith("usage.total_tokens=")) return "返回 usage.total_tokens=" + summary.split("=").at(-1) + "。";
      if (summary === "usage missing or total_tokens absent") return "未返回 usage.total_tokens。";
      if (summary.startsWith("single request latency=")) return "单次请求延迟 " + summary.split("=").at(-1) + "。";
      if (summary.startsWith("stream chunks=")) return "流式返回 " + summary.split("=").at(-1) + " 个片段。";
      if (summary === "stream usage returned") return "流式响应返回 usage 信息。";
      if (summary === "stream usage missing") return "流式响应未返回 usage 信息。";
      if (summary === "json mode responded") return "JSON mode 有响应。";
      if (summary === "json schema ok") return "JSON Schema 响应可解析。";
      if (summary === "tool call detected") return "检测到 tool call。";
      if (summary === "no tool call in response") return "响应中没有 tool call。";
      if (summary === "multi turn responded") return "多轮上下文有响应。";
      if (summary === "stability ok") return "稳定性复测正常。";
      if (summary === "deep stability ok") return "深度稳定性复测正常。";
      if (summary === "needle-in-context responded") return "长上下文定位有响应。";
      if (summary === "coding task responded") return "代码任务有响应。";
      if (summary === "agent plan json responded") return "Agent 计划 JSON 有响应。";
      if (summary === "shell output reasoning responded") return "终端输出理解有响应。";
      if (summary === "patch generation responded") return "补丁生成有响应。";
      return summary || "--";
    }
    function statusTone(status) {
      if (status === "pass" || status === "ok" || status === "normal" || status === "low") return "ok";
      if (status === "warn" || status === "partial_compatible" || status === "degraded" || status === "medium") return "warn";
      if (status === "fail" || status === "high" || status === "incident") return "bad";
      return "";
    }
    function scoreColor(score) {
      if (score >= 82) return "var(--primary)";
      if (score >= 60) return "var(--warn)";
      return "var(--bad)";
    }
    function heatClass(score) {
      if (!Number.isFinite(Number(score))) return "empty";
      if (score >= 82) return "good";
      if (score >= 60) return "mid";
      return "low";
    }
    function gradeForScore(score) {
      if (score >= 92) return "S";
      if (score >= 82) return "A";
      if (score >= 72) return "B";
      if (score >= 60) return "C";
      if (score >= 45) return "D";
      return "E";
    }
    function average(values) {
      const valid = values.filter((value) => Number.isFinite(Number(value)));
      return valid.length ? Math.round(valid.reduce((sum, value) => sum + Number(value), 0) / valid.length) : 0;
    }
    function setStage(active) {
      const order = ["detect", "models", "config", "running", "report"];
      const activeIndex = Math.max(0, order.indexOf(active));
      document.querySelectorAll("[data-stage-step]").forEach((node) => {
        const index = order.indexOf(node.dataset.stageStep);
        node.classList.toggle("is-active", index === activeIndex);
        node.classList.toggle("is-done", index >= 0 && index < activeIndex);
      });
    }
    function modelDimension(model, key) {
      return (model.dimensions || []).find((dimension) => dimension.key === key);
    }
    function modelDimensionScore(model, key) {
      return modelDimension(model, key)?.score ?? "--";
    }
    function reportAverageScore(report) {
      return average((report.models || []).map((model) => model.overallScore));
    }
    function reportWeakestDimension(report) {
      const dimensions = DIMENSIONS.map(([key, label]) => {
        const score = average((report.models || []).map((model) => modelDimension(model, key)?.score));
        return { key, label, score };
      }).filter((dimension) => dimension.score > 0);
      dimensions.sort((left, right) => left.score - right.score);
      return dimensions[0] || { key: "unknown", label: "暂无", score: 0 };
    }
    function productionVerdict(report) {
      const score = reportAverageScore(report);
      const hasFail = (report.models || []).some((model) => model.overallStatus === "fail" || model.identityRisk === "high");
      const hasWarn = (report.models || []).some((model) => model.overallStatus === "warn" || model.identityRisk === "medium");
      if (hasFail || score < 66) return "不建议直接用于生产";
      if (hasWarn || score < 88) return "可用于低风险场景";
      return "可用于普通生产流量";
    }
    function remainingTimeLabel(snapshot) {
      const progress = snapshot.progress || { percent: 0 };
      const percentValue = Number(progress.percent);
      if (snapshot.status === "done") return "已完成";
      if (!Number.isFinite(percentValue) || percentValue <= 0 || !snapshot.startedAt) return "计算中";
      const elapsedMs = Date.now() - Date.parse(snapshot.startedAt);
      if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return "计算中";
      const remainingMs = elapsedMs * ((100 - percentValue) / percentValue);
      if (remainingMs < 60_000) return "<1 分钟";
      return Math.max(1, Math.ceil(remainingMs / 60_000)) + " 分钟";
    }
    function stageDimensionLabel(current) {
      const text = String(current || "");
      if (text.includes("协议")) return "协议兼容";
      if (text.includes("结构化") || text.includes("工具")) return "结构化与工具调用";
      if (text.includes("稳定") || text.includes("延迟")) return "稳定性 / 性能";
      if (text.includes("能力")) return "核心能力";
      if (text.includes("证据") || text.includes("报告")) return "报告汇总";
      if (text.includes("队列") || text.includes("通道")) return "准备中";
      return "等待维度";
    }
    function shareUrlForRun(runId) {
      return new URL("/share/" + encodeURIComponent(runId), location.origin).toString();
    }
    function isLocalHost(host) {
      const value = String(host || "").trim().toLowerCase();
      if (!value) return false;
      let hostname = value;
      if (value.startsWith("[")) hostname = value.slice(1, value.indexOf("]") > 0 ? value.indexOf("]") : undefined);
      else hostname = value.split(":")[0] || value;
      return hostname === "localhost" || hostname === "localhost." || hostname === "0.0.0.0" || hostname === "::1" || hostname === "127.0.0.1" || hostname.startsWith("127.");
    }
    function reportIsPublicShareable(report) {
      return report?.publishMode === "public" && !isLocalHost(report?.canonicalHost);
    }
    async function copyText(text) {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        notify("分享链接已复制。", "ok");
      } catch {
        notify("复制失败，请手动复制公开详情页里的链接。", "warn");
      }
    }
    function updateEstimate() {
      const count = state.selected.size;
      const suite = SUITES[state.suite] || SUITES.quick;
      const requests = count * suite.requests;
      $("selectedCount").textContent = String(count);
      $("requestEstimate").textContent = String(requests);
      $("tokenEstimate").textContent = count ? "~" + (count * suite.input) + " / ~" + (count * suite.output) : "--";
      $("durationEstimate").textContent = count ? suite.duration : "--";
      $("runBtn").disabled = !state.detection || state.detection.protocol !== "openai-compatible" || count === 0 || !state.captchaPassed;
    }
    function renderDimensionHelp() {
      $("dimensionHelp").innerHTML = DIMENSIONS.map(([key, label, desc]) => '<div class="dimension"><div class="dimension-top"><div><h3>' + label + '</h3><div class="sub">' + desc + '</div></div><span class="chip">' + key + '</span></div></div>').join("");
    }
    function renderModels() {
      if (!state.detection) {
        $("modelList").innerHTML = '<div class="mini"><span>尚未探测</span><b>点击上方“探测模型”</b></div>';
        return;
      }
      if (!state.models.length) {
        $("modelList").innerHTML = '<div class="mini"><span>模型目录为空</span><b>请检查权限或 Base URL</b></div>';
        return;
      }
      $("modelList").innerHTML = state.models.map((model) => '<label class="model-row"><input type="checkbox" data-model="' + h(model.id) + '"' + (state.selected.has(model.id) ? " checked" : "") + ' /><span class="model-token"><span class="name mono">' + h(model.id) + '</span><span class="model-meta"><span class="chip info">' + h(groupText(model.group)) + '</span><small class="mono">family=' + h(model.family || "unknown") + '</small></span></span></label>').join("");
      $("modelList").querySelectorAll("input").forEach((input) => input.addEventListener("change", () => {
        if (input.checked) state.selected.add(input.dataset.model);
        else state.selected.delete(input.dataset.model);
        updateEstimate();
        setStage(state.selected.size ? "config" : "models");
      }));
    }
    function renderModelLoading() {
      $("modelChip").textContent = "扫描中";
      $("modelChip").className = "chip info pulse-chip";
      $("modelList").classList.add("is-loading");
      $("modelList").innerHTML = Array.from({ length: 6 }, () => '<div class="model-row model-row-loading"><span class="model-token"><span class="model-loading-line"></span><span class="model-loading-line short"></span></span></div>').join("");
    }
    async function detect() {
      const baseUrl = $("baseUrl").value.trim();
      const apiKey = $("apiKey").value;
      if (!baseUrl || !apiKey) { notify("请填写 Base URL 和 API Key。", "warn"); return; }
      $("detectChip").textContent = "探测中";
      $("detectChip").className = "chip warn pulse-chip";
      $("detectBtn").disabled = true;
      $("detectBtn").classList.add("is-loading");
      renderModelLoading();
      setStage("detect");
      try {
        const detection = await jsonFetch("/api/detect", { baseUrl, apiKey });
        state.detection = detection;
        state.models = detection.models || [];
        state.selected = new Set();
        $("protocolText").textContent = detection.protocol;
        $("resolvedText").textContent = detection.resolvedBaseUrl;
        $("modelCount").textContent = state.models.length + " 个";
        $("responsesText").textContent = detection.supportsResponsesApi ? "支持" : "未确认";
        $("detectChip").textContent = detection.status;
        $("detectChip").className = "chip " + statusTone(detection.status);
        $("modelChip").textContent = detection.protocol === "openai-compatible" ? (state.models.length ? "待选择" : "目录为空") : "暂不支持运行";
        $("modelChip").className = "chip " + (detection.protocol === "openai-compatible" && state.models.length ? "ok" : detection.protocol === "anthropic-compatible" ? "warn" : "bad");
        $("modelList").classList.remove("is-loading");
        renderModels();
        if (detection.protocol !== "openai-compatible") {
          $("results").innerHTML = '<div class="mini"><span>协议已识别</span><b>当前评分套件仅支持 OpenAI-compatible 运行</b></div>';
        }
        setStage("models");
        updateEstimate();
      } catch (error) {
        $("detectChip").textContent = "失败";
        $("detectChip").className = "chip bad";
        $("modelChip").textContent = "探测失败";
        $("modelChip").className = "chip bad";
        $("modelList").classList.remove("is-loading");
        $("modelList").innerHTML = '<div class="mini"><span>探测失败</span><b>请检查 Base URL 或 API Key</b></div>';
        notify(error.message || String(error), "bad");
      } finally {
        $("detectBtn").disabled = false;
        $("detectBtn").classList.remove("is-loading");
      }
    }
    function renderResults(report) {
      $("resultChip").textContent = "已生成";
      $("resultChip").className = "chip ok";
      setStage("report");
      const averageScore = reportAverageScore(report);
      const weakest = reportWeakestDimension(report);
      const warningCount = (report.models || []).reduce((sum, model) => sum + (model.checks || []).filter((check) => check.status !== "pass").length, 0);
      const shareable = reportIsPublicShareable(report);
      const shareUrl = shareable ? shareUrlForRun(report.runId) : "";
      const matrixRows = (report.models || []).map((model) => {
        const cells = DIMENSIONS.map(([key]) => {
          const score = modelDimensionScore(model, key);
          return '<td><span class="heat ' + heatClass(Number(score)) + '">' + h(score) + '</span></td>';
        }).join("");
        return '<tr><td><strong class="mono">' + h(model.model) + '</strong><div class="sub">' + h(groupText(model.nameFamilyGuess)) + ' · 身份风险：' + h(riskText(model.identityRisk)) + '</div></td><td class="score-cell">' + h(model.overallScore) + '</td><td><span class="chip ' + statusTone(model.overallStatus) + '">' + h(model.grade || gradeForScore(model.overallScore)) + '</span></td>' + cells + '<td class="verdict-cell">' + h(model.verdict) + '</td></tr>';
      }).join("");
      const evidenceBlocks = (report.models || []).map((model) => {
        const importantChecks = (model.checks || []).filter((check) => check.status !== "pass");
        const passChecks = (model.checks || []).filter((check) => check.status === "pass");
        const importantRows = importantChecks.length
          ? importantChecks.map((check) => '<div class="evidence-row"><span class="chip ' + statusTone(check.status) + '">' + h(statusText(check.status)) + '</span><span>' + h(checkLabel(check.name)) + ' · ' + h(summaryText(check)) + '</span><span class="mono">' + h(check.latencyMs ?? "-") + 'ms</span></div>').join("")
          : '<div class="evidence-row"><span class="chip ok">通过</span><span>未发现失败或警告级关键风险。通过项默认收起，可展开查看完整证据。</span><span class="mono">--</span></div>';
        const passRows = passChecks.map((check) => '<div class="evidence-row"><span class="chip ok">通过</span><span>' + h(checkLabel(check.name)) + ' · ' + h(summaryText(check)) + '</span><span class="mono">' + h(check.latencyMs ?? "-") + 'ms</span></div>').join("");
        return '<details class="evidence-block" open><summary><span>' + h(model.model) + ' · 关键证据</span><span class="chip ' + (importantChecks.length ? "warn" : "ok") + '">' + importantChecks.length + ' 条风险</span></summary><div class="evidence-body">' + importantRows + '</div></details><details class="evidence-block"><summary><span>' + h(model.model) + ' · 全部通过项</span><span class="chip ok">' + passChecks.length + ' 项通过</span></summary><div class="evidence-body">' + passRows + '</div></details>';
      }).join("");
      const shareAction = shareable
        ? '<div class="result-actions"><span>公开详情页</span><b class="mono">' + h(shareUrl) + '</b><button class="btn secondary" data-copy-share="' + h(shareUrl) + '">复制链接</button></div>'
        : '<div class="result-actions"><span>公开详情页</span><b>本地地址不进入天梯，也不生成公开分享。</b></div>';
      $("results").innerHTML =
        '<section class="report-hero"><div class="verdict-card"><div class="grade-line"><strong>' + h(report.grade || gradeForScore(averageScore)) + '</strong><span>' + h(averageScore) + ' / 100</span></div><h3>' + h(productionVerdict(report)) + '</h3><p>最需要关注的是「' + h(weakest.label) + '」维度。' + (shareable ? '报告已自动写入天梯；' : '本地开发地址仅生成本次报告；') + 'API Key 未保存、未展示、未进入公开记录。</p></div><div class="report-kpis"><div class="mini"><span>模型数</span><b>' + h((report.models || []).length) + '</b></div><div class="mini"><span>警告检查</span><b>' + h(warningCount) + '</b></div><div class="mini"><span>Suite</span><b>' + h(report.suite) + '</b></div><div class="mini"><span>请求数</span><b>' + h(report.estimatedRequests) + '</b></div></div></section>' +
        shareAction +
        '<section class="matrix-wrap"><table class="result-matrix"><thead><tr><th>模型</th><th>总分</th><th>等级</th>' + DIMENSIONS.map(([, label]) => '<th>' + h(label) + '</th>').join("") + '<th>结论</th></tr></thead><tbody>' + matrixRows + '</tbody></table></section>' +
        '<section class="evidence-list">' + evidenceBlocks + '</section>';
      $("results").querySelectorAll("[data-copy-share]").forEach((button) => button.addEventListener("click", () => copyText(button.dataset.copyShare)));
    }
    function renderRunSnapshot(snapshot) {
      state.currentSnapshot = snapshot;
      $("resultChip").textContent = snapshot.status === "done" ? "已生成" : snapshot.status === "failed" ? "失败" : "运行中";
      $("resultChip").className = "chip " + (snapshot.status === "failed" ? "bad" : snapshot.status === "done" ? "ok" : "warn");
      if (snapshot.status === "done") setStage("report");
      else if (snapshot.status === "running" || snapshot.status === "queued") setStage("running");
      const progress = snapshot.progress || { percent: 0, current: "等待状态" };
      const percentValue = Math.max(0, Math.min(100, Number(progress.percent) || 0));
      const latest = state.runEvents[0]?.payload || {};
      const currentModel = latest.model || String(progress.current || "").split(" · ")[0] || "--";
      const currentDimension = latest.dimension ? dimensionMeta(latest.dimension)[1] : latest.check?.dimension ? dimensionMeta(latest.check.dimension)[1] : stageDimensionLabel(progress.current);
      const warnCount = state.runEvents.filter(({ payload }) => (payload.check?.status || payload.status) === "warn").length;
      const failCount = state.runEvents.filter(({ payload }) => (payload.check?.status || payload.status) === "fail").length;
      const remainingText = remainingTimeLabel(snapshot);
      const checkProgressText = h(progress.completed) + ' / ' + h(progress.total);
      const phaseDefs = [
        ["端点探测", "endpoint", 8],
        ["模型队列", String(snapshot.modelCount || 0) + " models", 18],
        ["维度执行", "6D checks", 72],
        ["证据采样", "evidence", 92],
        ["报告生成", "report", 100]
      ];
      const phaseRail = phaseDefs.map((phase, index) => {
        const previousGate = index === 0 ? -1 : phaseDefs[index - 1][2];
        const phaseClass = snapshot.status === "done" || percentValue >= phase[2]
          ? " is-done"
          : percentValue >= previousGate
            ? " is-active"
            : "";
        return '<div class="run-phase' + phaseClass + '"><span class="mono">0' + (index + 1) + '</span><b>' + h(phase[0]) + '</b><small class="mono">' + h(phase[1]) + '</small></div>';
      }).join("");
      const signalLevel = Math.max(1, Math.min(12, Math.ceil(percentValue / 9)));
      const signalGrid = Array.from({ length: 12 }, (_, index) => '<i class="' + (index < signalLevel ? "is-on" : "") + '" style="--delay:' + (index * 70) + 'ms"></i>').join("");
      $("results").innerHTML =
        '<article class="run-dashboard"><div class="run-dial" style="--p:' + h(percentValue) + '%"><strong>' + h(percentValue) + '</strong><span>阶段</span></div><div class="run-main"><div class="result-head"><div><h3>检测进行中</h3><div class="sub">' + h(progress.current) + ' · ' + h(snapshot.suite) + ' · 自动进入天梯</div></div><span class="chip info">LIVE</span></div><div class="run-phase-rail">' + phaseRail + '</div><div class="run-console-grid"><div class="run-signal"><div><span class="mono">SIGNAL</span><b>' + h(snapshot.status === "done" ? "REPORT" : snapshot.status === "failed" ? "ERROR" : "RUNNING") + '</b></div><div class="signal-grid">' + signalGrid + '</div></div><div class="score-grid run-kpis"><div class="mini"><span>当前模型</span><b class="mono">' + h(currentModel) + '</b></div><div class="mini"><span>当前维度</span><b>' + h(currentDimension) + '</b></div><div class="mini"><span>阶段进度</span><b>' + h(percentValue) + '%</b></div><div class="mini"><span>检查进度</span><b>' + checkProgressText + '</b></div><div class="mini"><span>失败数</span><b>' + h(failCount) + '</b></div><div class="mini"><span>警告数</span><b>' + h(warnCount) + '</b></div><div class="mini"><span>预计剩余</span><b>' + h(remainingText) + '</b></div><div class="mini"><span>Key</span><b>未保存</b></div></div></div><div class="bar run-progress"><i style="--w:' + h(percentValue) + '%;--c:var(--primary)"></i></div><div class="event-log-head"><span>实时事件</span><b class="mono">' + h(state.runEvents.length) + ' events</b></div><div id="runEventLog" class="event-log"></div></div></article>';
      renderRunEvents();
    }
    function appendRunEvent(kind, payload) {
      state.runEvents.unshift({ kind, payload });
      state.runEvents = state.runEvents.slice(0, 12);
      renderRunEvents();
    }
    function renderRunEvents() {
      const log = $("runEventLog");
      if (!log) return;
      log.innerHTML = state.runEvents.map(({ kind, payload }) => {
        const status = payload.check?.status || payload.status || "running";
        const label = kind === "dim" ? payload.dimension : payload.check?.name;
        const summary = kind === "dim" ? ("维度完成 · " + payload.score) : payload.check?.summary;
        return '<div class="event-row"><span class="chip ' + statusTone(status) + '">' + h(statusText(status)) + '</span><span class="event-main">' + h(payload.model) + ' · ' + h(kind === "dim" ? dimensionMeta(label)[1] : checkLabel(label)) + ' · ' + h(kind === "dim" ? summary : summaryText(payload.check)) + '</span><span class="event-meta">' + h(payload.completedChecks || "-") + ' / ' + h(payload.totalChecks || "-") + '</span></div>';
      }).join("");
    }
    function connectRunStream(sseUrl, runId) {
      return new Promise((resolve, reject) => {
        const source = new EventSource(sseUrl);
        source.addEventListener("queued", (event) => renderRunSnapshot(JSON.parse(event.data)));
        source.addEventListener("status", (event) => renderRunSnapshot(JSON.parse(event.data)));
        source.addEventListener("check", (event) => appendRunEvent("check", JSON.parse(event.data)));
        source.addEventListener("dim", (event) => appendRunEvent("dim", JSON.parse(event.data)));
        source.addEventListener("done", (event) => {
          const payload = JSON.parse(event.data);
          source.close();
          resolve(payload.report);
        });
        source.addEventListener("error", async () => {
          source.close();
          try {
            const data = await getJson("/api/run/" + encodeURIComponent(runId));
            if (data.report) {
              resolve(data.report);
              return;
            }
            reject(new Error(data.snapshot?.error || "运行失败"));
          } catch {
            reject(new Error("运行失败"));
          }
        });
      });
    }
    async function run() {
      if (!state.captchaPassed || !state.captchaToken) { notify("请先通过人机验证。", "warn"); return; }
      $("runBtn").disabled = true;
      $("runBtn").classList.add("is-loading");
      state.runEvents = [];
      $("resultChip").textContent = "运行中";
      $("resultChip").className = "chip warn";
      try {
        const data = await jsonFetch("/api/run/start", {
          baseUrl: $("baseUrl").value.trim(),
          apiKey: $("apiKey").value,
          detection: state.detection,
          models: [...state.selected],
          suite: state.suite,
          publishMode: state.publishMode,
          captchaToken: state.captchaToken
        });
        renderRunSnapshot(data.snapshot);
        const report = await connectRunStream(data.sseUrl, data.runId);
        state.report = report;
        renderResults(report);
        if (state.publishMode === "public") loadLeaderboard();
      } catch (error) {
        $("resultChip").textContent = "失败";
        $("resultChip").className = "chip bad";
        notify(error.message || String(error), "bad");
      } finally {
        $("runBtn").classList.remove("is-loading");
        updateEstimate();
      }
    }
    function scorePolicyText(policy) {
      if (policy === "balanced_family_aggregation") return "family=all · balanced aggregation";
      if (policy === "independent_openai_family") return "family=openai · independent ranking";
      if (policy === "independent_claude_family") return "family=claude · independent ranking";
      return "independent ranking";
    }
    const FAMILY_UI = {
      all: {
        title: "综合榜",
        scopeText: "综合榜读取 family=all 聚合行；先分别计算 GPT / Claude 族榜，再均衡合成，不是前端筛选。",
        testScopeText: "表格测试数为综合榜去重 run 数；子标签展示 GPT / Claude 分项有效公开次数。",
        coverageHead: "覆盖族 / 独立 IP"
      },
      openai: {
        title: "OpenAI / GPT 系",
        scopeText: "OpenAI / GPT 系榜只读取 family=openai 的聚合行；Claude 样本不会改变 GPT 榜排名。",
        testScopeText: "测试数、独立 IP、ASN、7d 天数均为 GPT/OpenAI-like 当前族口径。",
        coverageHead: "GPT 覆盖 / 独立 IP"
      },
      claude: {
        title: "Claude 系",
        scopeText: "Claude 系榜只读取 family=claude 的聚合行；GPT 样本不会抹平 Claude 风险。",
        testScopeText: "测试数、独立 IP、ASN、7d 天数均为 Claude-like 当前族口径。",
        coverageHead: "Claude 覆盖 / 独立 IP"
      }
    };
    function familyUi(family) {
      return FAMILY_UI[family] || FAMILY_UI.all;
    }
    function syncFamilyControls() {
      document.querySelectorAll("[data-family]").forEach((btn) => btn.classList.toggle("is-active", btn.dataset.family === state.family));
      document.querySelectorAll("[data-detail-family]").forEach((btn) => btn.classList.toggle("is-active", btn.dataset.detailFamily === state.family));
    }
    function rowRank(row, index) {
      if (row.sampleStatus === "insufficient") {
        return '<span class="rank-cell"><b class="rank-badge obs">OBS</b><small>观察样本</small></span>';
      }
      return '<span class="rank-cell"><b class="rank-badge">' + h(index + 1) + '</b><small>正式排名</small></span>';
    }
    function familyLabel(row) {
      if (row.family === "all" && row.familyBreakdown) {
        const openai = row.familyBreakdown.openai ? "GPT " + row.familyBreakdown.openai.score : "GPT --";
        const claude = row.familyBreakdown.claude ? "Claude " + row.familyBreakdown.claude.score : "Claude --";
        return openai + " / " + claude;
      }
      return row.topModels.map((m) => m.model + " " + m.score).join(" / ");
    }
    function testCountMeta(row) {
      if (row.family === "all" && row.familyBreakdown) {
        const openai = row.familyBreakdown.openai ? "GPT " + row.familyBreakdown.openai.testCount : "GPT 0";
        const claude = row.familyBreakdown.claude ? "Claude " + row.familyBreakdown.claude.testCount : "Claude 0";
        return openai + " / " + claude;
      }
      if (row.family === "openai") return "GPT family";
      if (row.family === "claude") return "Claude family";
      return "current family";
    }
    function rowGrade(row) {
      const raw = String(row.grade || "").trim();
      if (raw && raw !== "—" && raw !== "--") return raw;
      const score = Number(row.leaderboardScore ?? row.latestOverall);
      if (!Number.isFinite(score)) return "--";
      return gradeForScore(row.sampleStatus === "single_family_capped" ? Math.min(score, 82) : score);
    }
    function gradeToneClass(grade) {
      if (grade === "S" || grade === "A") return "ok";
      if (grade === "B" || grade === "C") return "warn";
      if (grade === "D" || grade === "E") return "bad";
      return "";
    }
    function relayAddress(row) {
      const scheme = row.scheme || "https";
      const root = row.rootPath && row.rootPath !== "/" ? row.rootPath.replace(/\/$/, "") : "";
      return scheme + "://" + row.host + root;
    }
    function familyBadge(row) {
      if (row.family === "openai") return "GPT";
      if (row.family === "claude") return "Claude";
      return "综合";
    }
    function sampleLabel(row) {
      if (row.sampleStatus === "valid") return "正式排名";
      if (row.sampleStatus === "single_family_capped") return "单族封顶";
      if (row.sampleStatus === "withdrawn") return "已撤回";
      return "观察样本";
    }
    function speedTone(probe) {
      if (!probe) return "";
      if (!probe.ok) return "bad";
      const total = Number(probe.totalMs);
      if (!Number.isFinite(total)) return "";
      if (total <= 800) return "ok";
      if (total <= 2000) return "warn";
      return "bad";
    }
    function speedLabel(probe) {
      if (!probe) return "未测速";
      if (!probe.ok) return "失败";
      const total = Number(probe.totalMs);
      if (!Number.isFinite(total)) return "可达";
      if (total <= 800) return "快";
      if (total <= 2000) return "正常";
      return "慢";
    }
    function probeSpeedCell(row) {
      const probe = row.latestProbe;
      if (!probe) {
        return '<span class="speed-cell muted"><b>未测速</b><small>点击获取当前连接速率</small><button type="button" class="probe-mini" data-probe-relay="' + h(row.relayIdPreview) + '">测速</button></span>';
      }
      const total = probe.totalMs == null ? "--" : probe.totalMs + "ms";
      const ttfb = probe.ttfbMs == null ? "--" : probe.ttfbMs + "ms";
      const http = probe.httpStatus == null ? "--" : String(probe.httpStatus);
      return '<span class="speed-cell ' + speedTone(probe) + '"><b>' + h(total) + '<em>' + h(speedLabel(probe)) + '</em></b><small>TTFB ' + h(ttfb) + ' · HTTP ' + h(http) + '</small></span>';
    }
    function qualityCell(row) {
      const grade = rowGrade(row);
      return '<span class="quality-cell"><span class="grade-badge ' + gradeToneClass(grade) + '">' + h(grade) + '</span><span><b class="mono">' + h(row.leaderboardScore) + '</b><small class="mono">latest ' + h(row.latestOverall) + ' / 7d ' + h(row.medianScore7d ?? row.latestOverall) + ' / trust ' + h(row.trustScore) + '</small></span></span>';
    }
    function addressCell(row) {
      return '<div class="address-cell"><div class="url-line"><span class="mono">' + h(relayAddress(row)) + '</span><span class="chip info">' + h(familyBadge(row)) + '</span></div><div class="sub mono">' + h(row.protocol) + ' · relay ' + h(row.relayIdPreview) + '</div></div>';
    }
    function coverageCell(row) {
      return '<div class="coverage-cell"><b>' + h(row.coverage) + '</b><span>' + h(familyLabel(row)) + '</span></div>';
    }
    async function probeLeaderboardRelay(relayId, button) {
      if (!relayId) return;
      if (button) {
        button.disabled = true;
        button.textContent = "测速中";
      }
      try {
        await jsonFetch("/api/relay/" + encodeURIComponent(relayId) + "/probe", {});
        await loadLeaderboard();
      } catch (error) {
        if (button) {
          button.disabled = false;
          button.textContent = "重试";
          button.title = error.message || String(error);
        }
        notify(error.message || String(error), "bad");
      }
    }
    function renderFamilyCards(data) {
      const families = data.availableFamilies || [];
      document.querySelectorAll("[data-family]").forEach((btn) => {
        const family = btn.dataset.family;
        const meta = families.find((item) => item.family === family);
        btn.classList.toggle("is-active", family === data.family);
        const small = document.querySelector('[data-family-meta="' + family + '"]');
        if (small) small.textContent = "family=" + family + " · " + (meta?.rankedCount ?? 0) + " ranked · " + (meta?.sampleCount ?? 0) + " samples";
      });
      syncFamilyControls();
    }
    function renderModelFilter(models) {
      const select = $("leaderModelFilter");
      if (!select) return;
      const current = select.value;
      select.innerHTML = '<option value="">全部模型</option>' + (models || []).map((model) => '<option value="' + h(model) + '">' + h(model) + '</option>').join("");
      select.value = (models || []).includes(current) ? current : "";
    }
    function renderPublicRunDetail(run) {
      state.currentRunId = run.id;
      state.currentRelayId = run.relayIdPreview;
      $("detailTitle").innerHTML = h(run.host || "公开结果") + ' · <em>' + h(run.grade) + '</em>';
      $("detailSubtitle").textContent = (run.rootPath || "/") + " · " + (run.protocol || "unknown") + " · run " + run.id;
      $("detailMeta").textContent = "family=" + state.family + " · " + h(run.startedAt) + (run.withdrawnAt ? " · 已撤回" : "");
      $("detailStatus").textContent = run.withdrawnAt ? "withdrawn" : run.status;
      $("detailStatus").className = "chip " + (run.withdrawnAt ? "warn" : statusTone(run.status === "done" ? "pass" : run.status));
      $("detailScore").textContent = h(run.overallScore);
      $("detailGrade").textContent = h(run.grade);
      $("detailSuite").textContent = h(run.suite);
      $("detailModelCount").textContent = String((run.modelSummaries || run.selectedModels || []).length);
      $("detailModels").innerHTML = (run.modelSummaries || []).length
        ? run.modelSummaries.map((model) => '<div class="dimension"><div class="dimension-top"><div><h3 class="mono">' + h(model.model) + '</h3><div class="sub">family=' + h(model.family) + ' · identity risk=' + h(model.identityRisk) + '</div></div><div class="bar"><i style="--w:' + h(model.score) + '%;--c:' + scoreColor(model.score) + '"></i></div><span class="chip">' + h(model.score) + '</span></div></div>').join("")
        : '<div class="mini"><span>模型摘要</span><b>' + h((run.selectedModels || []).join(" / ") || "--") + '</b></div>';
      $("probeBtn").disabled = !state.currentRelayId;
      loadProbeHistory();
      if (state.currentRelayId && !state.probedRelays.has(state.currentRelayId)) {
        state.probedRelays.add(state.currentRelayId);
        runProbe({ auto: true });
      }
    }
    async function loadPublicRunDetail(runId) {
      try {
        const data = await getJson("/api/public-run/" + encodeURIComponent(runId));
        renderPublicRunDetail(data.run);
      } catch (error) {
        $("detailTitle").innerHTML = '公开结果 <em>不存在</em>';
        $("detailMeta").textContent = error.message || String(error);
        $("detailStatus").textContent = "404";
        $("detailStatus").className = "chip bad";
        $("detailModels").innerHTML = '<div class="mini"><span>无法加载</span><b>请从天梯重新进入</b></div>';
        state.currentRelayId = null;
        $("probeBtn").disabled = true;
      }
    }
    function ms(value) {
      return value == null ? "--" : h(value) + "ms";
    }
    function widthForMs(value) {
      if (value == null) return 0;
      return Math.max(4, Math.min(100, Math.round(Number(value) / 8)));
    }
    function setProbeBar(id, value) {
      const node = $(id);
      if (node) node.style.setProperty("--w", widthForMs(value) + "%");
    }
    function renderProbe(probe) {
      $("probeStatus").textContent = probe.ok ? "可达" : "失败";
      $("probeStatus").className = "chip " + (probe.ok ? "ok" : "bad");
      $("probeMeta").textContent = probe.ok
        ? ("目标 " + h(probe.target) + " · " + h(probe.probedAt))
        : ("测速失败 · " + h(probe.error || "unknown"));
      $("probeDns").textContent = ms(probe.dnsMs);
      $("probeTcp").textContent = ms(probe.tcpMs);
      $("probeTls").textContent = ms(probe.tlsMs);
      $("probeTtfb").textContent = ms(probe.ttfbMs);
      setProbeBar("probeDnsBar", probe.dnsMs);
      setProbeBar("probeTcpBar", probe.tcpMs);
      setProbeBar("probeTlsBar", probe.tlsMs);
      setProbeBar("probeTtfbBar", probe.ttfbMs);
      $("probeTotal").textContent = ms(probe.totalMs);
      $("probeHttp").textContent = probe.httpStatus == null ? "--" : String(probe.httpStatus);
      $("probeIp").textContent = probe.ip || "--";
      $("probeAttempts").textContent = String(probe.attempts || 1);
    }
    function renderProbeHistory(probes) {
      $("probeHistory").innerHTML = probes.length
        ? probes.slice(0, 5).map((probe) => '<div class="dimension"><div class="dimension-top"><div><h3 class="mono">' + h(probe.probedAt) + '</h3><div class="sub">' + h(probe.target) + ' · HTTP ' + h(probe.httpStatus ?? "--") + ' · IP ' + h(probe.ip || "--") + '</div></div><div class="bar"><i style="--w:' + widthForMs(probe.totalMs) + '%;--c:' + (probe.ok ? 'var(--primary)' : 'var(--bad)') + '"></i></div><span class="chip ' + (probe.ok ? 'ok' : 'bad') + '">' + ms(probe.totalMs) + '</span></div></div>').join("")
        : '<div class="mini"><span>历史测速</span><b>暂无数据</b></div>';
    }
    async function loadProbeHistory() {
      if (!state.currentRelayId) {
        renderProbeHistory([]);
        return;
      }
      try {
        const data = await getJson("/api/relay/" + encodeURIComponent(state.currentRelayId) + "/probes?limit=8");
        renderProbeHistory(data.probes || []);
        if ((data.probes || []).length) renderProbe(data.probes[0]);
      } catch {
        renderProbeHistory([]);
      }
    }
    async function runProbe(options = {}) {
      if (!state.currentRelayId) return;
      $("probeBtn").disabled = true;
      $("probeStatus").textContent = "测速中";
      $("probeStatus").className = "chip warn";
      try {
        const data = await jsonFetch("/api/relay/" + encodeURIComponent(state.currentRelayId) + "/probe", {});
        renderProbe(data.probe);
        await loadProbeHistory();
      } catch (error) {
        $("probeStatus").textContent = "失败";
        $("probeStatus").className = "chip bad";
        $("probeMeta").textContent = options.auto ? "自动测速失败，可稍后手动重试。" : (error.message || String(error));
      } finally {
        $("probeBtn").disabled = !state.currentRelayId;
      }
    }
    async function loadLeaderboard() {
      const include = "0";
      const query = encodeURIComponent(($("leaderSearch")?.value || "").trim());
      const model = encodeURIComponent($("leaderModelFilter")?.value || "");
      const sort = encodeURIComponent($("leaderSort")?.value || "leaderboard");
      const data = await getJson("/api/leaderboard?family=" + state.family + "&includeInsufficient=" + include + "&q=" + query + "&model=" + model + "&sort=" + sort);
      const rows = data.rows || [];
      state.family = data.family || state.family;
      const meta = familyUi(state.family);
      renderFamilyCards(data);
      renderModelFilter(data.availableModels || []);
      $("leaderTitle").textContent = data.title || "综合榜";
      $("leaderSub").textContent = scorePolicyText(data.scorePolicy) + " · " + routeHash("leaderboard", data.family);
      $("leaderPolicy").textContent = data.rankingFormula === "latest_30_median7d_40_trust_30" ? "latest×30% · median7d×40% · trust×30%" : h(data.rankingFormula);
      $("leaderScopeText").textContent = meta.scopeText;
      $("leaderTestCountScopeText").textContent = meta.testScopeText;
      $("leaderRankedCount").textContent = String(data.summary?.rankedCount ?? "--");
      $("leaderSampleCount").textContent = String(data.summary?.sampleCount ?? "--");
      $("leaderAverageScore").textContent = data.summary?.averageScore == null ? "--" : String(data.summary.averageScore);
      $("leaderMedianTrust").textContent = data.summary?.medianTrust == null ? "--" : String(data.summary.medianTrust);
      $("leaderRows").innerHTML = rows.length ? rows.map((row, index) => '<tr data-run-id="' + h(row.latestRunId || "") + '" data-relay-id="' + h(row.relayIdPreview || "") + '"><td>' + rowRank(row, index) + '</td><td>' + addressCell(row) + '</td><td>' + qualityCell(row) + '</td><td>' + probeSpeedCell(row) + '</td><td>' + coverageCell(row) + '</td><td><span class="test-count-cell"><b>' + h(row.testCount) + '</b><span>' + h(sampleLabel(row)) + ' · ' + h(testCountMeta(row)) + '</span><small class="mono">IP ' + h(row.uniqueIpCount) + ' · ASN ' + h(row.uniqueAsnCount) + '</small></span></td><td class="mono time-cell">' + h(row.lastTestedAt) + '</td></tr>').join("") : '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:26px">当前筛选下没有可展示的中转站。公开运行一次后会出现在这里。</td></tr>';
      $("leaderRows").querySelectorAll("[data-probe-relay]").forEach((button) => button.addEventListener("click", (event) => {
        event.stopPropagation();
        probeLeaderboardRelay(button.dataset.probeRelay, button);
      }));
      $("leaderRows").querySelectorAll("[data-run-id]").forEach((row) => row.addEventListener("click", () => {
        if (!row.dataset.runId) return;
        setRoute("detail", { run: row.dataset.runId, family: state.family });
      }));
    }
    async function loadOfficial() {
      renderOfficialLoading();
      try {
        const data = await getJson("/api/official");
        state.official = data.providers || [];
        if (!state.official.some((item) => item.provider === state.officialProvider)) {
          state.officialProvider = state.official[0]?.provider || "OpenAI";
        }
        renderOfficial();
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        renderOfficialError(message);
      }
    }
    function renderOfficialLoading() {
      const providers = ["OpenAI", "Claude", "Gemini"];
      $("providerList").innerHTML = providers.map((provider) => '<button class="provider-loading" disabled><span class="provider-top"><b>' + provider + '</b><span class="chip info">同步中</span></span><span class="skeleton-line"></span><span class="skeleton-line short"></span></button>').join("");
      $("officialTitle").textContent = "同步官方状态";
      $("officialUpdated").textContent = "正在连接官方状态源";
      $("officialState").textContent = "同步中";
      $("officialState").className = "chip info";
      $("officialOverview").innerHTML = providers.map((provider) => '<button class="overview-loading" disabled><span>' + provider + '</span><b>同步中</b><small class="mono">loading</small></button>').join("");
      $("officialKpis").innerHTML = Array.from({ length: 4 }, (_, index) => '<div class="mini skeleton-mini"><span>' + ["官方 uptime", "基线延迟", "近 30 日事件", "状态"][index] + '</span><b></b></div>').join("");
      $("officialComponents").innerHTML = Array.from({ length: 4 }, () => '<div class="dimension skeleton-dimension"><div class="dimension-top"><div><h3></h3><div class="sub"></div></div><span class="chip">--</span></div></div>').join("");
      $("officialEvents").innerHTML = Array.from({ length: 3 }, () => '<div class="dimension skeleton-dimension"><div class="dimension-top"><div><h3></h3><div class="sub"></div></div><span class="chip">--</span></div></div>').join("");
    }
    function renderOfficialError(message) {
      $("providerList").innerHTML = '<div class="mini"><span>官方来源</span><b>同步失败</b></div>';
      $("officialTitle").textContent = "官方状态";
      $("officialUpdated").textContent = message || "无法连接官方状态源";
      $("officialState").textContent = "失败";
      $("officialState").className = "chip bad";
      $("officialOverview").innerHTML = "";
      $("officialKpis").innerHTML = "";
      $("officialComponents").innerHTML = '<div class="empty-report"><span class="chip bad">同步失败</span><b>官方状态暂时不可用</b><p>请稍后刷新重试；中转站实测功能不受影响。</p></div>';
      $("officialEvents").innerHTML = "";
    }
    function renderOfficial() {
      $("providerList").innerHTML = state.official.map((item) => '<button class="' + (item.provider === state.officialProvider ? "is-active" : "") + '" data-provider="' + item.provider + '"><span class="provider-top"><b>' + h(item.provider) + '</b><span class="chip ' + statusTone(item.state) + '">' + h(statusText(item.state)) + '</span></span><span class="provider-meta"><span>近 30 日事件</span><strong class="mono">' + h(item.incidents30d) + '</strong></span><span class="provider-meta"><span>基线延迟</span><strong class="mono">' + h(item.baselineLatencyMs) + 'ms</strong></span></button>').join("");
      $("providerList").querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => { state.officialProvider = btn.dataset.provider; renderOfficial(); }));
      const item = state.official.find((provider) => provider.provider === state.officialProvider) || state.official[0];
      if (!item) return;
      state.officialProvider = item.provider;
      $("officialTitle").textContent = item.provider + " API";
      $("officialUpdated").textContent = "更新于 " + item.updatedAt;
      $("officialState").textContent = statusText(item.state);
      $("officialState").className = "chip " + statusTone(item.state);
      $("officialOverview").innerHTML = state.official.map((provider) => '<button class="' + (provider.provider === state.officialProvider ? "is-active" : "") + '" data-provider-overview="' + h(provider.provider) + '"><span>' + h(provider.provider) + '</span><b class="' + statusTone(provider.state) + '">' + h(statusText(provider.state)) + '</b><small class="mono">' + h(provider.incidents30d) + ' events</small></button>').join("");
      $("officialOverview").querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => { state.officialProvider = btn.dataset.providerOverview; renderOfficial(); }));
      $("officialKpis").innerHTML = '<div class="mini"><span>官方 uptime</span><b>' + h(item.uptime30d) + '</b></div><div class="mini"><span>基线延迟</span><b>' + h(item.baselineLatencyMs) + 'ms</b></div><div class="mini"><span>近 30 日事件</span><b>' + h(item.incidents30d) + '</b></div><div class="mini"><span>状态</span><b>' + h(statusText(item.state)) + '</b></div>';
      $("officialComponents").innerHTML = item.components.map((component) => '<div class="dimension"><div class="dimension-top"><div><h3>' + h(component.name) + '</h3><div class="sub">官方组件状态</div></div><span class="chip ' + statusTone(component.status) + '">' + h(statusText(component.status)) + '</span></div></div>').join("");
      $("officialEvents").innerHTML = item.events.map((event) => '<div class="dimension"><div class="dimension-top"><div><h3>' + h(event.title) + '</h3><div class="sub">' + h(event.date) + '</div></div><span class="chip ' + statusTone(event.status) + '">' + h(statusText(event.status)) + '</span></div></div>').join("");
    }

    document.querySelectorAll("[data-route-link]").forEach((btn) => btn.addEventListener("click", () => setRoute(btn.dataset.routeLink)));
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => btn.addEventListener("click", () => setTheme(btn.dataset.themeChoice)));
    document.querySelectorAll("[data-suite]").forEach((btn) => btn.addEventListener("click", () => { state.suite = SUITES[btn.dataset.suite] ? btn.dataset.suite : "quick"; document.querySelectorAll("[data-suite]").forEach((x) => x.classList.toggle("is-active", x === btn)); updateEstimate(); }));
    document.querySelectorAll("[data-family]").forEach((btn) => btn.addEventListener("click", () => { state.family = btn.dataset.family; syncFamilyControls(); if ($("leaderModelFilter")) $("leaderModelFilter").value = ""; history.replaceState(null, "", routeHash("leaderboard", state.family)); loadLeaderboard(); }));
    document.querySelectorAll("[data-detail-family]").forEach((btn) => btn.addEventListener("click", () => { state.family = btn.dataset.detailFamily; syncFamilyControls(); history.replaceState(null, "", routeHash("detail", state.family, state.currentRunId)); if (state.currentRunId) loadPublicRunDetail(state.currentRunId); }));
    window.addEventListener("hashchange", () => { const next = parseHash(); setRoute(next.route || "home", { family: next.family, run: next.run, updateHash: false }); });
    $("detectBtn").addEventListener("click", detect);
    $("runBtn").addEventListener("click", run);
    $("captcha").addEventListener("change", () => setCaptchaToken($("captcha").checked ? "local-human" : ""));
    $("leaderModelFilter").addEventListener("change", loadLeaderboard);
    $("leaderSort").addEventListener("change", loadLeaderboard);
    $("leaderSearch").addEventListener("input", loadLeaderboard);
    $("detailBackBtn").addEventListener("click", () => setRoute("leaderboard", { family: state.family }));
    $("probeBtn").addEventListener("click", () => runProbe());

    setTheme(localStorage.getItem("relay-check-theme") || "system");
    loadCaptchaMode();
    renderDimensionHelp();
    updateEstimate();
    const initial = parseHash();
    setRoute(initial.route || "home", { family: initial.family, run: initial.run });
  `;
}
