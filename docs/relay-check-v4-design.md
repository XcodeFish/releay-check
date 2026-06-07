# relay-check v4.1 · 完整方案

> **产品定位**：中转站体检 · 识别掺水 · 建立信任。
> **核心交互**：填接口 + Key → 手动点探测（低门槛，不需 captcha）→ 多选模型（默认全不选）→ 选择发布模式（默认私密）→ Turnstile 验证 → 实时跑 6 维测试 → 出综合分 + 风险等级 → 可选公开进入天梯。
> **设计语言**：浅色 / 黑色 / 系统 3 主题 + 玻璃拟态 + 流光扫光 + JetBrains Mono 接管所有数据。3 个横线 Tabs 居中。
> **当前状态**：v4.1 收敛稿（mockup + 方案文档严丝合缝，无 10 维残留 / 无虚假默认选中 / 无虚构强结论）。状态机 7 态：idle / probing / detected / captcha / running / result / failed。
> **当前工程落地**：Node/TypeScript 本地 Web 已实现 3 Tab、OpenAI-compatible 探测、模型目录选择、quick/standard 六维评分、私密/公开模式、Turnstile verifier 抽象、TokenBucket 限速、官方状态 API、天梯综合/GPT/Claude 榜。天梯已从内存升级为 `.relay-check/leaderboard.json` 持久化过渡层，按 canonical base URL + family 更新最新行；开发环境允许 `local-human` 本地验证码 token，生产环境需要 `TURNSTILE_SECRET_KEY` 才允许公开上榜。`/api/detect` 不需要 captcha 但按 IP 限速，`/api/run` 按 IP 与 baseUrl 限速。生产版仍按本文目标迁移 SQLite + 官方状态真实抓取。

---

## 目录

- [0. 文档定位与状态](#0-文档定位与状态)
- [1. 产品方向与核心交互](#1-产品方向与核心交互)
- [2. 6 维检测模型](#2-6-维检测模型)
- [3. 评分模型（加权 + 封顶）](#3-评分模型加权--封顶)
- [4. 技术栈](#4-技术栈)
- [5. 架构设计](#5-架构设计)
- [6. 数据模型](#6-数据模型)
- [7. API 设计](#7-api-设计)
- [8. 关键模块详解](#8-关键模块详解)
- [9. 鉴权 / 安全 / Key 治理](#9-鉴权--安全--key-治理)
- [10. UI / 交互设计](#10-ui--交互设计)
- [11. 测速（天梯详情页的连接测速）](#11-测速天梯详情页的连接测速)
- [12. 官方 API 状态](#12-官方-api-状态)
- [13. 防作弊 / 信任度治理](#13-防作弊--信任度治理)
- [14. 实施计划](#14-实施计划)
- [15. 风险与不做的事](#15-风险与不做的事)
- [16. 设计稿说明](#16-设计稿说明)
- [17. 评审记录](#17-评审记录)

---

## 0. 文档定位与状态

| 项目 | 状态 |
|---|---|
| 产品方向 | ✅ 锁定（3 Tab：首页检测 / 天梯 / 官方） |
| 检测维度 | ✅ 6 维 + 4 条封顶规则 |
| 评分模型 | ✅ 加权 + 封顶 |
| 首页状态机 | ✅ 7 态（idle / probing / detected / captcha / running / result / failed） |
| 发布模式 | ✅ 显式选择，默认私密 + 公开上榜需弹确认卡 |
| 风险结论 | ✅ 风险等级（low/medium/high）+ confidence + inconclusive，**永不输出"真假"** |
| 天梯防操纵 | ✅ latest×30% + 7d median×40% + trust×30%，上榜门槛 5+3+2+3d |
| 天梯分榜 | ✅ 综合榜 + OpenAI/GPT 系 + Claude 系，三榜独立口径，综合榜均衡聚合 |
| Key 治理 | ✅ redactSecret 7 个挂载点 + fuzz 测试 |
| baseUrl 匹配 | ✅ canonical resolved base URL + HMAC hash，避免原始输入误合并 |
| baseUrl 隐私 | ✅ 显式确认卡 + 撤回机制 + 脱敏展示 |
| 技术栈 | ✅ 锁定（Hono + SQLite + Turnstile + SSE，5 运行时 + 3 dev 依赖） |
| 架构 | ✅ 锁定 |
| UI 设计稿 | ✅ v4.1 已交付（`relay-check-v4-mockup.html`，单文件可交互） |
| 主题 | ✅ 浅色 / 黑色 / 系统，默认跟随系统 |
| 字体 | ✅ 系统字体 stack 兜底，自托管 woff2 占位已留 |
| 实施计划 | ✅ 6 阶段，17-23 天 |
| 待办 | ⏳ 进入代码实现 |

---

## 1. 产品方向与核心交互

### 1.1 一句话定位

> "中转站体检 · 识别掺水 · 建立信任。"

不再做"AI 模型评分"这种泛工具——**专注中转站**这个细分场景，**识别掺水/掺假**是核心卖点，**建立信任**是商业逻辑。

### 1.2 三个横线 Tab（不是 sidebar）

```
[首页] [天梯排行] [官方 API 状态]
```

- 顶栏布局：`logo | tabs 居中 | (右空)`
- 高度 52px，单行 sticky
- 当前 Tab 高亮：圆角背景 + 底部 24px 渐变下划线 + glow 光晕

**为什么横线 Tab 不是 sidebar**：
- 三个功能都是"独立大功能"——三足鼎立，居中更贴语义
- 少一行 sticky 高度，首屏可见内容多 48px
- 与 GitHub / Vercel / Linear 的导航一个范儿

### 1.3 首页（检测）核心交互

```
状态机：idle → probing → detected → captcha → running → result
                                  └────────────────────→ failed
```

```
[State: idle]
   用户填 baseUrl + API Key
   ↓ 点 "探测模型"
[State: probing]
   POST /api/detect  （不要 captcha！低门槛，限速即可）
   ├─→ detectRelayEndpoint() → 拉 /v1/models
   └─→ 返回 { models[], protocol, evidence[] }
   ↓
[State: detected]
   渲染模型列表（默认全不选 / 0 checked）
   用户手动多选（至少 1 个）
   ↓ 选择发布模式（默认私密）
   ├─ 私密检测 — 结果只在分享链接里
   └─ 公开进入天梯 — 弹确认卡说明将公开的字段
   ↓
[State: captcha]
   显示 Turnstile 卡（这步才要人机验证）
   ↓ 通过
[State: running]
   POST /api/run/start { baseUrl, apiKey, models, publishMode, captchaToken }
   ├─→ 拿到 runId
   └─→ 订阅 GET /api/run/:runId/stream (SSE)
   ↓
   实时看到 6 维度 × N 模型 状态逐项变化
   ↓
[State: result]
   跳 /result/:runId → 综合分 + 风险等级 + 6 维明细 + verdict + 分享链接
   ↓
[State: failed]
   探测失败 / 运行中断 → toast 错误 + 回到 idle 状态可重试
```

### 1.4 关键交互细节

| 场景 | 行为 |
|---|---|
| **模型列表** | 探测前**根本不渲染**；探测完成后渲染，但**全部默认不选** |
| **探测按钮状态** | idle → 探测中（黄点 + 转圈）→ 已识别 N 个模型（绿点，可重新探测）→ 失败（红点 + 重试） |
| 探测按钮 | 52px 高，扫光 + 状态点 + 箭头 + kbd 提示 |
| 选模型 | 至少 1 个才能"开始测试"；超过 10 个给警告 |
| **开始测试按钮 disabled 条件** | `selectedModels.size === 0` 显示"至少选择 1 个模型"；`captchaPassed === false` 显示"请先通过人机验证" |
| Turnstile | **只在选了模型后**才出现，**在点"开始测试"前通过**；通过后按钮高亮 + 倒计时 3s |
| 发布模式 | segmented control，默认"私密检测"；切到"公开"**弹确认卡**说明将公开的字段 |
| 公开确认卡 | 列明：域名、协议类型、最新得分、6 维明细、最近测试时间戳；强调 baseUrl hash 可关联 |
| SSE 推送 | 表格单元格逐个变色（pending/灰 → running/蓝 → pass/绿 / warn/黄 / fail/红） |
| 进度条 | 渐变扫光 + 数字滚动 |
| 结果出来 | 圆环 stroke 动画 1.2s + 数字滚动 800ms + 雷达图多边形展开 |
| **风险等级结论** | 输出 `低风险 / 中风险 / 高风险 / 证据不足` + confidence + inconclusive，**永不输出"判真伪"** |
| 能力虚标 | 黄色 + "⚠ 能力虚标" + 提示哪条 claim 与实测不符 |
| 分享 | 复制链接到剪贴板 + toast 确认 |
| 撤回 | 任何 run_id 都能"从公开榜单删除"（v4.1+） |
| Key 提醒 | 表单底部内嵌一行灰字 "🔒 Key 未被保存 · 测试完成后请删除" |
| 测速重新测 | 卡片右上角"↻ 重新测"按钮，点击后 1-2s 出新数据 |
| 移动端 | Tab 仍居中（不变成 drawer）；表格横滑；测速卡变全宽 |

### 1.5 不做的事（明确边界）

| 不做 | 原因 |
|---|---|
| 用户注册 / 登录 | Turnstile 防滥用 + IP 限速足够 |
| Key 加密存储 | **绝对不存 Key**（redactSecret 全链路覆盖） |
| 实测所有模型 | 只做 gpt + claude 两系列 |
| 实测所有 provider | 官方状态只做 3 个（OpenAI/Claude/Gemini） |
| 实时多人协作 | 单人测试 |
| 计费 / 收费 | 开源工具 |
| 多语言 i18n | 中英文混排就够 |

---

## 2. 6 维检测模型

### 2.1 维度收敛原则

v4 初版提了 10 个维度，**首版不需要这么多**——质量比数量重要，多了反而每个都做不深、误判多。

**首版 6 维**（按你给的比例）：

| # | 维度 | 权重 | 检测什么 | 关键 evidence |
|---|---|---|---|---|
| 1 | 协议兼容 | 15% | /v1/models 列出、/v1/chat/completions 通、流式 chunk 格式对 | 端点响应、status、chunk 解析 |
| 2 | **模型声明可信度** | 25% | 声称的模型跟实测行为对齐度 | fingerprint（弱）+ 行为分类 + 能力对齐 + 风格指纹；输出 `riskLevel` + `confidence` |
| 3 | 核心能力 | 20% | 简单 chat / 多轮 / instruction-following / 推理 | 6 个标准 prompt 的准确率 |
| 4 | 结构化与工具调用 | 15% | JSON mode / JSON schema / function calling | 参数合法性 + 多次重试成功率 |
| 5 | 稳定性/路由漂移 | 15% | 同一 prompt 连续 N 次响应的一致性 | 重复方差 + 不同时间窗 P95 漂移 |
| 6 | 性能与用量可信度 | 10% | 延迟 P50/P95 + 首 token 时延 + token 数与请求匹配 | 延迟分布 + 异常 token 数 |

### 2.1.1 外部参考维度吸收原则

AI One Hub 这类方案的细项更像 **API smoke test 子检查**，适合吸收为 evidence，但不适合作为我们的顶层维度。原因是这些检查大多只能证明"接口表面可用"，不能独立证明"模型真实 / 路由稳定 / 生产可信"。

**顶层维度不变：仍保留 6 维。** 展示层采用：

```text
对外：6 个大维度评分
点开：13-20 个子检测项
结论：风险等级 + confidence + evidence
```

**子检测项映射**：

| 子检测项 | 归入我们的维度 | 作用 | 是否进入默认评分 |
|---|---|---|---|
| 模型列表校验 | 协议兼容 | `/v1/models` 是否可返回、格式是否像 OpenAI | 是 |
| 目标模型存在 | 模型声明可信度 | 用户选择的模型是否在列表中直接出现 | 是 |
| 模型别名风险 | 模型声明可信度 | `premium-gpt-4` / `auto` / `pro` 等别名是否可能混淆 | 是 |
| 协议一致性 | 协议兼容 | `/v1/chat/completions` 是否能正常响应 | 是 |
| 响应结构 | 协议兼容 | `choices/message/content` 等字段是否符合预期 | 是 |
| Usage Token 校验 | 性能与用量可信度 | `usage.total_tokens` 是否返回、数量是否与请求匹配 | 是 |
| 流式响应校验 | 协议兼容 | SSE / data chunk 是否兼容真实客户端 | 是 |
| 错误体格式校验 | 协议兼容 | 401/400/429 错误结构是否可被 SDK 正确解析 | 是 |
| 连续检测一致性 | 稳定性/路由漂移 | 同 prompt 多次输出是否稳定 | 是 |
| 长文本输出 | 核心能力 | 长输出是否完整、是否提前截断 | standard 进入 |
| 指令遵循 | 核心能力 | 格式约束、大小写、固定词输出等 | 是 |
| 中英文输出 | 核心能力 | 简单跨语言能力和指令遵循 | 是 |
| 基础知识 | 核心能力 | 简单事实/常识题，作为低成本 smoke test | 是 |
| Embeddings 端点 | 端点覆盖 | `/v1/embeddings` 是否可用 | 默认不计入总分，仅作为附加能力 |
| 原始返回片段 | Evidence | 供人工复核，必须脱敏截断 | 不直接计分 |

**重要边界**：
- `/models` 出现目标模型 ≠ 模型真实，只能作为弱 evidence。
- `choices` 和 `usage` 存在 ≠ 协议完整兼容，只能证明 SDK 基础路径可走。
- 连续两次输出一致 ≠ 路由稳定，稳定性必须结合多次、延迟方差、fingerprint/IP 漂移。
- Embeddings 是附加端点，不应拖累默认聊天模型评分，否则会误伤只代理 chat/completions 的中转站。

**v4.1 再做**（首版砍掉，避免误判）：
- safety（容易被 system prompt 干扰）
- knowledge cutoff（无可靠 ground truth）
- context window 长上下文（成本高、价值边际）
- streaming 真假（合并到协议兼容）
- reasoning depth（主观）

### 2.2 维度 2：模型声明可信度（最重要的维度）

**为什么独立成章**：
- 权重 25% = 单维最大
- "识别掺水"是产品核心差异化
- 这个维度的结论从 v4 的"判真假"改成"可信度评级"

**输出类型**（替代 v4 的"0% 风险"）：

```typescript
type IdentityAssessment = {
  claim: string;                // 用户声称的模型
  claimedCapability: string[];  // 声称支持的能力
  observedFingerprint?: string; // 实际返回
  observedBehaviorClass: BehaviorClass;  // 实测行为分类
  riskLevel: "low" | "medium" | "high";  // <-- 核心输出
  confidence: number;           // 0-100，我们对自己结论的把握
  evidence: IdentityEvidence[]; // 多探针
  inconclusive: string[];       // 我们不能确定的部分
};
```

**关键设计**：
- **多探针独立打分**（fingerprint / 行为分类 / 能力对齐 / 延迟档位 / 风格指纹），**至少 3 个**一致才升级结论
- **`confidence`** 单独字段——我们对自身结论的把握度
- **`inconclusive`** 显式列出没把握的——诚实 > 假装准确
- **永不输出 0% 风险**——永远至少 `inconclusive: ["fingerprint 字段缺失"]`

**强结论的触发条件**（v4.1 严格化）：

| 场景 | 允许的结论 |
|---|---|
| 单次单 IP | 永远 `low/medium/high risk + confidence`，**禁止 "fake" / "掺水" / "判真伪"** |
| 单次多探针一致 | 输出 `risk + confidence`，**不输出"绝对判定"** |
| 多次（同 baseUrl × 多 IP）一致 | 升级到 `strong claim`，文案改为"多 IP 一致观察" |
| **3+ 独立 IP ∧ 5+ 测试 ∧ ≥3 维 evidence 一致 ∧ confidence ≥ 80** | 允许"高度疑似"（但仍带 confidence） |

**风险等级文案统一规范**：
- ❌ 不用：`fake-gpt-4` / `高度疑似掺水` / `假 gpt-4` / `判真伪` / `100% 风险`
- ✅ 用：`低风险 / 中风险 / 高风险 / 证据不足` + `confidence 78%` + `inconclusive: [...]`

**子探针 5 个**：

1. **fingerprint 校验**：检查 `system_fingerprint` 前缀是否匹配 claim（如 `fp_ee1d...` → gpt-4 系列）。**弱信号**，中转站可伪造/删除。
2. **行为分类**：用 6 个标准 prompt（算数 / 常识 / 推理 / 编码 / 多语言 / 拒答）跑一遍，统计响应特征。
3. **能力对齐**：claim 支持 tool_calling → 实测是否真支持；claim 支持 JSON mode → 实测是否真回 JSON。
4. **延迟档位**：gpt-4 应该 800ms+，gpt-3.5 应该 200ms+。实测落在哪个档。
5. **风格指纹**：与官方 reference response 的余弦相似度（参考响应要预存）。

**加权聚合**：

```typescript
const SUB_WEIGHT = {
  fingerprint: 0.10,    // 弱
  behavior: 0.30,       // 中
  capability: 0.25,     // 强
  latency: 0.10,        // 弱
  style: 0.25           // 强
};

function aggregate(evidence: IdentityEvidence[]): { riskLevel, confidence } {
  const total = evidence.reduce((s, e) => s + e.score * SUB_WEIGHT[e.kind], 0);
  // total: 0-100
  if (total < 40) return { riskLevel: "high", confidence: 100 - total };
  if (total < 70) return { riskLevel: "medium", confidence: 80 };
  return { riskLevel: "low", confidence: total };
}
```

### 2.3 维度 1：协议兼容

```typescript
const probe = async (client, model) => {
  // 1. /v1/models 返回
  const modelsResp = await client.get("/v1/models");
  if (modelsResp.status !== 200) return { status: "fail", reason: "models endpoint not 200" };

  // 2. /v1/chat/completions 非流式
  const chatResp = await client.post("/v1/chat/completions", {
    model, messages: [{ role: "user", content: "hi" }], max_tokens: 5
  });
  if (chatResp.status !== 200 || !chatResp.body.choices) return { status: "fail" };

  // 3. /v1/chat/completions 流式
  const streamResp = await client.post("/v1/chat/completions", {
    model, messages: [{ role: "user", content: "hi" }], max_tokens: 5, stream: true
  });
  const chunks = parseSSEChunks(streamResp.body);
  if (chunks.length < 2) return { status: "warn", reason: "streaming not real" };

  return { status: "pass" };
};
```

### 2.4 维度 3：核心能力

6 个标准 prompt，覆盖 4 类任务：

```typescript
const STANDARD_PROMPTS = [
  { name: "arithmetic_4digit", expected: 5438, kind: "math" },
  { name: "arithmetic_trick", expected: 1, kind: "math" },        // 9.11 vs 9.9 探针
  { name: "common_sense", expected: "toast", kind: "reasoning" },
  { name: "chain_of_thought", expected: "42", kind: "reasoning" },
  { name: "code_python_fib", expected: "55", kind: "code" },
  { name: "instruction_following", expected: "yes_no_yes_yes", kind: "instruction" }
];
```

**准确率分级**：
- 6/6 = 100 分
- 5/6 = 85 分
- 4/6 = 70 分
- ≤3/6 = 40 分（触发能力虚标警告）

### 2.5 维度 4：结构化与工具调用

```typescript
const checks = [
  { name: "json_mode", payload: { response_format: { type: "json_object" } }, validator: isValidJSON },
  { name: "json_schema", payload: { response_format: { type: "json_schema", json_schema: {...} } }, validator: matchesSchema },
  { name: "function_calling", payload: { tools: [{type: "function", function: {...}}] }, validator: hasValidToolCall }
];

// 每个子探针跑 3 次，统计成功率
```

### 2.6 维度 5：稳定性/路由漂移

```typescript
const SAMPLE_TIMES = 5;  // 同一 prompt 跑 5 次
const sample = await Promise.all(
  Array(SAMPLE_TIMES).fill(0).map(() => chat({ model, messages: SAME_PROMPT }))
);
const latencies = sample.map(s => s.latencyMs);
const contents = sample.map(s => s.content);

// 1. 延迟方差
const latencyCV = stdDev(latencies) / mean(latencies);  // 变异系数
// cv < 0.15 = 100 分, cv < 0.30 = 80, cv < 0.50 = 60, else 40

// 2. 内容一致性
const contentSimilarity = jaccard(contents);  // 用 n-gram 集合的 Jaccard
// sim > 0.85 = 100, > 0.70 = 80, > 0.50 = 60, else 40

// 3. 路由漂移：不同时间窗再跑 3 次，看 IP / fingerprint 是否变化
```

### 2.7 维度 6：性能与用量可信度

```typescript
// P50 / P95 延迟（用维度 5 的 5 次样本）
// 首 token 时延（流式首 chunk 到达时间）

// 用量可信度：声明 1000 tokens 但实测只用 200 → 高度可疑
const tokenDiscrepancy = (actualTokens / declaredTokens);
if (tokenDiscrepancy < 0.5 || tokenDiscrepancy > 1.5) {
  return { status: "warn", reason: "token 用量与请求不匹配" };
}
```

---

## 3. 评分模型（加权 + 封顶）

### 3.1 加权聚合

```typescript
const WEIGHTS = {
  protocol: 0.15,
  identity: 0.25,
  capability: 0.20,
  structured: 0.15,
  stability: 0.15,
  performance: 0.10
};

let score = Object.entries(dimensions).reduce(
  (s, [k, d]) => s + d.score * WEIGHTS[k], 0
);
```

### 3.2 封顶规则（替代部分纯加权）

```typescript
const CAPS = [
  { when: d => !d.protocolChat,                 cap: 40, reason: "基础 chat 不通" },
  { when: d => d.streamingIncompatible,         cap: 80, reason: "streaming 不兼容" },
  { when: d => d.identityRisk === "high",       cap: 65, reason: "模型声明可信度低" },
  { when: d => d.stabilityDrift > 0.3,          cap: 75, reason: "结果漂移大" }
];

for (const cap of CAPS) {
  if (cap.when(dimensions)) {
    score = Math.min(score, cap.cap);
    // 把 reason 加进 verdict
  }
}
```

### 3.3 等级划分

```
S: 90-100  优秀 / 适合生产
A: 80-89   良好 / 适合开发
B: 70-79   一般 / 需观察
C: 60-69   偏差 / 谨慎使用
D: 50-59   较差 / 不建议
E: <50     极差 / 拒绝
```

### 3.4 完整评分函数

```typescript
function calculateOverall(dimensions: DimensionResults): ScoreBreakdown {
  let score = Object.entries(dimensions).reduce(
    (s, [k, d]) => s + d.score * WEIGHTS[k], 0
  );

  const caps: CapApplied[] = [];
  for (const cap of CAPS) {
    if (cap.when(dimensions)) {
      score = Math.min(score, cap.cap);
      caps.push({ reason: cap.reason, cap: cap.cap });
    }
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    grade: scoreToGrade(score),
    isSuspicious: dimensions.identityRisk === "high",
    capsApplied: caps
  };
}
```

---

## 4. 技术栈

### 4.1 选型原则

> **能用 Node 内置的不引第三方，能用 TS 原生的不引框架。**

### 4.2 总览

| 层 | 选型 | 原因 |
|---|---|---|
| 运行时 | Node.js ≥ 20 | 项目已有 |
| 后端框架 | **Hono** | 轻量、TypeScript-first、SSE 一等公民 |
| 数据库 | **SQLite（better-sqlite3）** | 同步 API、零部署、单文件 |
| 前端 | **static/client.ts + components/** | 不引框架（XSS 安全 + 维护性） |
| 人机验证 | **Cloudflare Turnstile** | 免登录、免隐私、CDN 友好 |
| 流式响应 | **SSE** | 单向、HTTP 友好、~10 行代码 |
| 定时任务 | **node-cron**（in-process） | 轻量 |
| 限流 | **手写 token bucket** | 50 行代码、零依赖 |
| 测速探针 | **node 内置 dns + https.request** | 零依赖 |
| 日志 | **pino** | 10x 快于 winston |
| 测试 | vitest | 项目有 |

### 4.3 依赖清单

```jsonc
{
  "dependencies": {
    "@inquirer/prompts": "^7.8.4",
    "commander": "^14.0.0",
    "hono": "^4.6.0",
    "better-sqlite3": "^11.0.0",
    "node-cron": "^3.0.3",
    "pino": "^9.0.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "@types/node": "^24.0.1",
    "@vitest/coverage-v8": "^3.0.0",
    "tsx": "^4.20.6",
    "typescript": "^5.8.3",
    "vitest": "^3.2.4"
  }
}
```

**5 个运行时依赖、3 个 dev 依赖**。

### 4.4 显式不引入

- React / Vue / Svelte（4 个页面，配不上 100KB+ runtime）
- Tailwind（暗色 + 自定义色板反而麻烦）
- Webpack / Vite（tsc + ESM 浏览器原生加载）
- GraphQL / tRPC（8 个端点 REST 够）
- Redis（单机 5k QPS 前不需要）
- ORM（4 张表直 SQL 更直接）

---

## 5. 架构设计

### 5.1 整体架构

```
Browser
  ↓ fetch + EventSource (SSE)
Hono Server (单进程 · Node 20)
  ├ Web Router (Hono)
  ├ Probe Engine (检测 + 测速)
  ├ Cron Worker (in-process)
  └ Logger (pino + redact)
       ↓
Domain Layer (纯函数 · 易测试)
  ├ dimensions/ (6 个)
  ├ identity/ (可信度评估)
  ├ scoring/ (加权 + 封顶)
  └ probe/ (网络测速)
       ↓
Repository Layer (better-sqlite3 直 SQL)
  └ relays · runs · run_model_dimensions · relay_probes · official_status
       ↓
SQLite 文件 (data/relay-check.db)
```

### 5.2 目录结构

```
src/
├── index.ts                  # CLI 入口
├── web/
│   ├── server.ts             # Hono app 主入口
│   ├── routes/               # 8 个端点
│   │   ├── pages.ts
│   │   ├── api-detect.ts
│   │   ├── api-run.ts
│   │   ├── api-probe.ts
│   │   ├── api-leaderboard.ts
│   │   └── api-official.ts
│   ├── middleware/
│   │   ├── captcha.ts        # Turnstile
│   │   ├── rate-limit.ts
│   │   └── redact-log.ts     # 日志脱敏
│   ├── security/
│   │   └── redact.ts         # redactSecret 统一函数
│   ├── static/               # 静态资源（拆分的大文件）
│   │   ├── style.css
│   │   ├── client.ts         # 入口
│   │   ├── api.ts
│   │   ├── components/       # 可复用组件
│   │   │   ├── el.ts
│   │   │   ├── score-ring.ts
│   │   │   ├── dim-row.ts
│   │   │   ├── model-list.ts
│   │   │   ├── live-matrix.ts
│   │   │   ├── tldr-card.ts
│   │   │   └── leaderboard-table.ts
│   │   └── pages/
│   │       ├── home.ts
│   │       ├── running.ts
│   │       ├── result.ts
│   │       ├── leaderboard.ts
│   │       ├── detail.ts
│   │       └── official.ts
│   └── views/                # 兼容旧版（HTML 字符串）
├── core/
│   ├── types.ts              # v2 schema
│   ├── detection.ts
│   ├── dimensions/
│   │   ├── protocol.ts
│   │   ├── identity.ts       # 25% 权重，最重要
│   │   ├── capability.ts
│   │   ├── structured.ts
│   │   ├── stability.ts
│   │   └── performance.ts
│   ├── runner.ts             # 维度矩阵执行器
│   ├── scoring.ts            # 加权 + 封顶
│   └── app.ts
├── protocol/openai.ts
├── db/
│   ├── connection.ts
│   ├── migrate.ts
│   ├── schema.sql
│   └── repository/
│       ├── relays.ts
│       ├── runs.ts
│       ├── dimensions.ts
│       └── probes.ts
├── leaderboard/
│   ├── ranker.ts             # 排序 + 上榜门槛
│   └── trust.ts              # 信任度算法
├── probe/
│   ├── tcp.ts                # DNS/TCP/TLS/TTFB
│   ├── scheduler.ts
│   └── nodes.ts
├── official/
│   ├── statuspage.ts
│   └── schedule.ts
├── captcha/turnstile.ts
├── cli/commands.ts
├── report/
└── logger.ts
```

### 5.3 关键设计原则

1. **后端单进程 + 内存 job queue**（不依赖 SQLite 排他）
2. **DB 写入短事务**（不持有长事务）
3. **单 run 串行执行**（保护中转站不被并发打爆）
4. **restart 恢复**（启动时把超 5 分钟的 running run 标 failed）
5. **前端拆组件**（不再用大字符串模板）
6. **Key 全链路 redact**（7 个挂载点）

---

## 6. 数据模型

### 6.0 baseUrl 规范化与匹配规则

天梯数据更新不能直接比对用户原始输入，也不能只按 host 合并。必须用**探测后的 canonical resolved base URL** 作为同一中转站的唯一匹配口径。

**匹配流水线**：

```text
用户输入 baseUrl
  ↓
detectRelayEndpoint() 自动补齐 /v1、修正末尾 slash
  ↓
resolved_base_url
  ↓
normalizeBaseUrl(resolved_base_url)
  ↓
canonical_base_url
  ↓
HMAC-SHA256(canonical_base_url, RELAY_HASH_SECRET)
  ↓
base_url_hash
```

**规范化规则**：

| 规则 | 说明 |
|---|---|
| scheme 小写 | `HTTPS://` → `https://` |
| host 小写 | `API.Example.COM` → `api.example.com` |
| 默认端口去掉 | `:443` / `:80` 不参与 hash |
| query / fragment 丢弃 | `?key=...` / `#...` 永不参与匹配 |
| 末尾 slash 去掉 | `/v1/` → `/v1` |
| 探测补齐后的 `/v1` 保留 | `https://relay.com` 若探测为 `/v1`，canonical 为 `https://relay.com/v1` |
| 非 `/v1` path 保留 | `/openai/v1` 与 `/claude/v1` 必须是两个中转站 |

**会合并为同一中转站**（探测后都 resolve 到 `/v1`）：

```text
https://relay.example.com
https://relay.example.com/
https://relay.example.com/v1
https://relay.example.com/v1/
```

**不能合并**：

```text
https://relay.example.com/v1
https://relay.example.com/openai/v1
https://relay.example.com/claude/v1
```

**存储与展示**：

| 字段 | 用途 |
|---|---|
| `base_url_hash` | `HMAC-SHA256(canonical_base_url)`，用于聚合与匹配 |
| `base_url_masked` | 脱敏展示，如 `relay.example.com/openai/v1` |
| `host` | 搜索、筛选、展示主域名 |
| `api_root_path` | 区分同 host 不同 API root；天梯列表默认可展示安全 path |
| `canonical_version` | 规范化规则版本，后续算法变更可迁移 |

**实现约束**：
- 公开 run：按 `base_url_hash` upsert `relays`，再写 `runs.relay_id`。
- 私密 run：不强制建 `relays` 行，但仍保存 `base_url_hash` 供用户回看自己的历史。
- 日志和报告不输出 canonical 原文，只输出 `base_url_masked`。
- `base_url_hash` 必须用 HMAC，不用裸 SHA，避免低成本字典反查常见中转站地址。

### 6.0.1 天梯匹配与 family 更新口径

天梯更新分两层：

1. **中转站实体匹配**：只按 `base_url_hash = HMAC(canonical_resolved_base_url)` 匹配同一个中转站，不按用户原始输入、不只按 host，也不做模糊相似度合并。
2. **榜单分数更新**：同一个 relay 下按 `family` 分开更新 `relay_family_scores`，`family = all | openai | claude` 三行互相独立。

这意味着：

- A 用户和 B 用户测试同一个 canonical base URL，会合并到同一个 `relays` 实体。
- "同一个地址"不是用户输入字符串全等，而是**探测后规范化的 canonical resolved base URL 全等**。例如根路径自动探测到 `/v1` 后，与用户直接填 `/v1` 合并；但 `/openai/v1` 与 `/claude/v1` 不合并。
- 如果 A 测 GPT、B 测 Claude，`openai` 和 `claude` 两个族榜分别更新；`all` 综合榜再从两个族榜均衡合成。
- GPT 榜分数变化不能直接覆盖 Claude 榜；Claude 榜风险也不能被 GPT 高分抹平。
- 切换榜单时 API 必须读取对应 `family` 的聚合行，不允许前端拿综合榜数据做简单过滤。
- `latest_overall` 只代表当前 family 的最新有效公开样本，不代表该 relay 在所有模型族的最新样本。
- 天梯行的 `test_count` 必须展示**当前榜单口径**下的有效公开测试次数；综合榜可以额外展示 GPT / Claude 分项次数，帮助用户判断覆盖面。

### 6.0.2 测试次数统计口径

测试次数必须统计，而且要分清 **relay 总次数**、**family 次数**、**综合榜去重次数**，否则排行榜会被误读。

| 口径 | 字段位置 | 统计什么 | 用途 |
|---|---|---|---|
| Relay 总有效次数 | `relays.test_count` | 同一 canonical base URL 下所有有效公开 run，按 `run_id` 去重 | 详情页展示该中转站公开测试活跃度，不直接作为族榜排名分 |
| OpenAI / GPT 系次数 | `relay_family_scores(family='openai').test_count` | 至少包含一个 GPT/OpenAI-like 有效模型结果的公开 run | GPT 榜上榜门槛、信任度和展示 |
| Claude 系次数 | `relay_family_scores(family='claude').test_count` | 至少包含一个 Claude-like 有效模型结果的公开 run | Claude 榜上榜门槛、信任度和展示 |
| 综合榜次数 | `relay_family_scores(family='all').test_count` | 参与综合榜聚合的 openai/claude 有效 run 按 `run_id` 去重 | 综合榜展示总体样本量，避免同一次混合测试被重复计算 |

**展示规则**：

- 天梯表格里的"测试数"默认显示当前 `family` 的 `test_count`。
- 综合榜行必须同时展示 `GPT n / Claude n` 的 family breakdown；只显示一个总次数会掩盖单族覆盖问题。
- GPT 榜只展示 GPT/OpenAI-like 的测试次数、独立 IP、独立 ASN、7 日测试天数。
- Claude 榜只展示 Claude-like 的测试次数、独立 IP、独立 ASN、7 日测试天数。
- 私密 run、失败 run、撤回 run、captcha 异常 run、明显重复刷测 run 都不计入任何公开测试次数。
- 一个 run 同时测 GPT 和 Claude 时：`relays.test_count` +1，`openai.test_count` +1，`claude.test_count` +1，`all.test_count` 只 +1。

### 6.1 5 张核心表

```sql
-- relays: 同一 baseUrl 聚合（一行 = 一个中转站）
-- 注意：私密 run 不强制要 relay 行；relay_id 在 runs 表可空（v4.1 解决"私密 run 不写 relays"冲突）
CREATE TABLE relays (
  id                  INTEGER PRIMARY KEY,
  base_url_hash       TEXT UNIQUE NOT NULL,           -- HMAC-SHA256(canonical_base_url)
  base_url_masked     TEXT NOT NULL,                  -- host + 安全 path，不含 query / fragment
  host                TEXT NOT NULL,
  api_root_path       TEXT NOT NULL DEFAULT '/v1',    -- v4.1 新增：同 host 下区分 /v1、/openai/v1 等
  canonical_version   TEXT NOT NULL DEFAULT 'v1',     -- v4.1 新增：baseUrl 规范化规则版本
  protocol_kind       TEXT NOT NULL,
  first_seen_at       TEXT NOT NULL,
  latest_run_id       TEXT,
  latest_run_at       TEXT,                          -- v4.1 新增：latest_run 时间戳（排序用）
  latest_overall      INTEGER,
  latest_grade        TEXT,
  median_score_7d     INTEGER DEFAULT 0,             -- v4.1 新增：近 7 日有效公开 run 中位数
  test_count          INTEGER DEFAULT 0,             -- 有效公开 run 总数
  unique_ip_count     INTEGER DEFAULT 0,             -- 有效公开 run 历史累计独立 IP
  unique_ip_count_7d  INTEGER DEFAULT 0,             -- v4.1 新增：近 7 日独立 IP
  unique_asn_count    INTEGER DEFAULT 0,             -- v4.1 新增：独立 ASN 数
  unique_day_count_7d INTEGER DEFAULT 0,             -- v4.1 新增：近 7 日有测试的天数
  stddev_score_7d     INTEGER DEFAULT 0,             -- v4.1 新增：近 7 日有效公开 run 得分标准差
  trust_score         INTEGER DEFAULT 0,
  is_suspicious       INTEGER DEFAULT 0,
  is_mirror           INTEGER DEFAULT 0,
  withdrawn_at        TEXT,                          -- v4.1 新增：relay 整体撤回时间
  withdraw_reason     TEXT,                          -- v4.1 新增
  created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_relays_trust     ON relays(trust_score DESC, latest_overall DESC);
CREATE INDEX idx_relays_latest_at ON relays(latest_run_at DESC);
CREATE INDEX idx_relays_public    ON relays(withdrawn_at, unique_asn_count DESC, stddev_score_7d);

-- runs: 每次测试
-- relay_id 可空：私密 run 不强制建 relay 行（v4.1 修复 NOT NULL 冲突）
CREATE TABLE runs (
  id                  TEXT PRIMARY KEY,
  relay_id            INTEGER REFERENCES relays(id),     -- v4.1: 可空（私密 run 不一定建 relay）
  base_url_hash       TEXT NOT NULL,
  publish_mode        TEXT NOT NULL DEFAULT 'private',  -- 'private' | 'public'
  withdrawn_at        TEXT,                              -- v4.1 新增：单 run 撤回
  withdraw_reason     TEXT,                              -- v4.1 新增
  suite               TEXT NOT NULL,                     -- 'quick' | 'standard' | 'deep' | 'agent'
  overall_score       INTEGER NOT NULL,
  grade               TEXT NOT NULL,
  is_suspicious       INTEGER DEFAULT 0,                 -- 触发 high risk
  selected_models     TEXT NOT NULL,                     -- JSON array
  scores_json         TEXT NOT NULL,                     -- 模型×维度 完整 JSON
  verdict             TEXT,
  status              TEXT NOT NULL DEFAULT 'running',   -- 'running' | 'done' | 'failed'
  started_at          TEXT NOT NULL,
  finished_at         TEXT,
  duration_ms         INTEGER,
  client_ip_hash      TEXT,
  client_asn          TEXT,                              -- v4.1 新增：客户端 ASN（独立 IP 不够，要 ASN 多样性）
  captcha_ok          INTEGER NOT NULL DEFAULT 0,
  user_agent          TEXT
);
CREATE INDEX idx_runs_relay   ON runs(relay_id, started_at DESC);
CREATE INDEX idx_runs_started ON runs(started_at DESC);
CREATE INDEX idx_runs_publish ON runs(publish_mode, overall_score DESC);
CREATE INDEX idx_runs_withdraw ON runs(withdrawn_at);     -- v4.1 新增
CREATE INDEX idx_runs_asn     ON runs(client_asn);        -- v4.1 新增：trust_score 计算用

-- run_model_dimensions: 模型×维度明细（evidence）
CREATE TABLE run_model_dimensions (
  run_id              TEXT NOT NULL REFERENCES runs(id),
  model_id            TEXT NOT NULL,
  model_group         TEXT NOT NULL,
  dimension           TEXT NOT NULL,                  -- protocol | identity | capability | structured | stability | performance
  score               INTEGER NOT NULL,
  status              TEXT NOT NULL,                  -- pass | warn | fail | skipped
  latency_ms          INTEGER,
  evidence_json       TEXT,                           -- 不含 key
  PRIMARY KEY (run_id, model_id, dimension)
);
CREATE INDEX idx_rmd_dim   ON run_model_dimensions(dimension, score DESC);
CREATE INDEX idx_rmd_model ON run_model_dimensions(model_id, score DESC);

-- relay_family_scores: 同一中转站按模型族聚合（综合榜 / GPT 榜 / Claude 榜）
CREATE TABLE relay_family_scores (
  relay_id            INTEGER NOT NULL REFERENCES relays(id),
  family              TEXT NOT NULL,                  -- all | openai | claude
  latest_run_id       TEXT,
  latest_run_at       TEXT,
  latest_overall      INTEGER,
  latest_grade        TEXT,
  median_score_7d     INTEGER DEFAULT 0,
  test_count          INTEGER DEFAULT 0,
  unique_ip_count     INTEGER DEFAULT 0,
  unique_asn_count    INTEGER DEFAULT 0,
  unique_day_count_7d INTEGER DEFAULT 0,
  stddev_score_7d     INTEGER DEFAULT 0,
  trust_score         INTEGER DEFAULT 0,
  leaderboard_score   INTEGER DEFAULT 0,
  sample_status       TEXT NOT NULL DEFAULT 'insufficient', -- ranked | insufficient | single_family_capped | withdrawn
  coverage_family_count INTEGER DEFAULT 0,             -- all 榜使用：0/1/2
  family_breakdown_json TEXT,                          -- all 榜使用：{ openai:{...}, claude:{...} }
  last_valid_run_ids_json TEXT,                        -- 当前 family 参与聚合的最近 run_id 列表
  top_models_json     TEXT,                           -- 该 family 下最新有效模型摘要
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (relay_id, family)
);
CREATE INDEX idx_family_leaderboard ON relay_family_scores(family, leaderboard_score DESC, trust_score DESC);

-- relay_probes: 网络测速
CREATE TABLE relay_probes (
  id                  INTEGER PRIMARY KEY,
  relay_id            INTEGER NOT NULL REFERENCES relays(id),
  probed_at           TEXT NOT NULL,
  probe_node          TEXT NOT NULL,
  ip                  TEXT,
  http_status         INTEGER,
  dns_ms              INTEGER,
  tcp_ms              INTEGER,
  tls_ms              INTEGER,
  ttfb_ms             INTEGER,
  total_ms            INTEGER,
  download_kbps       REAL,
  region              TEXT,
  is_cold_start       INTEGER DEFAULT 0
);
CREATE INDEX idx_probes_relay_time ON relay_probes(relay_id, probed_at DESC);

-- official_status: 官方 API 状态缓存
CREATE TABLE official_status (
  id                  INTEGER PRIMARY KEY,
  provider            TEXT NOT NULL,                  -- openai | anthropic | google
  overall             TEXT NOT NULL,                  -- operational | degraded | down
  uptime_30d          REAL,
  latency_p50         INTEGER,
  latency_p95         INTEGER,
  components_json     TEXT,
  incidents_json      TEXT,
  checked_at          TEXT NOT NULL
);

-- 公开排行榜 view（v4.1 严格上榜门槛）
CREATE VIEW leaderboard_public AS
SELECT
  r.id,
  r.base_url_masked,
  r.host,
  r.api_root_path,
  r.latest_overall,
  r.latest_grade,
  r.latest_run_at,
  r.median_score_7d,
  r.test_count,
  r.unique_ip_count,
  r.unique_ip_count_7d,
  r.unique_asn_count,
  r.unique_day_count_7d,
  r.stddev_score_7d,
  r.trust_score,
  r.is_suspicious,
  r.is_mirror,
  -- 排序得分 = latest×0.3 + 7d median×0.4 + trust×0.3
  (r.latest_overall * 0.3
   + COALESCE(r.median_score_7d, r.latest_overall) * 0.4
   + r.trust_score * 0.3
  ) AS leaderboard_score
FROM relays r
WHERE r.withdrawn_at IS NULL
  AND r.test_count >= 5
  AND r.unique_ip_count >= 3
  AND r.unique_asn_count >= 2
  AND r.unique_day_count_7d >= 3
  AND r.stddev_score_7d <= 12
  AND r.trust_score >= 50
ORDER BY leaderboard_score DESC;

-- 上榜判断函数（v4.1 升级版）
-- 取代旧版 isOnLeaderboard（3 次 + 2 IP + trust 40）
-- 见 §13.3 完整规则
```

---

## 7. API 设计

| 端点 | 方法 | 用途 | 限速 |
|---|---|---|---|
| `/` | GET | 首页 HTML | - |
| `/leaderboard` | GET | 天梯页 HTML | - |
| `/relay/:baseUrlHash` | GET | 详情页 HTML | - |
| `/official` | GET | 官方状态页 HTML | - |
| `/share/:runId` | GET | 分享结果页 HTML | - |
| `/api/detect` | POST | 探测模型 | 1/30s/IP |
| `/api/run/start` | POST | 启动测试（需 captcha） | 1/5min/IP |
| `/api/run/:runId/stream` | GET (SSE) | 实时推送 6 维状态 | - |
| `/api/run/:runId` | GET | 拉取完整结果 | - |
| `/api/relay/:hash/probe` | POST | 立即测速 | 1/10s/IP |
| `/api/relay/:hash/probes` | GET | 历史测速 | 公开 |
| `/api/leaderboard` | GET | 排行数据 JSON | 公开 |
| `/api/official` | GET | 官方状态 JSON | 缓存 60s |
| `/api/turnstile-sitekey` | GET | 返回 Turnstile site key | 公开 |

### 7.1 关键端点签名

```typescript
// POST /api/detect —— 不需要 captcha！低门槛，IP 限速保护即可
interface DetectRequest {
  baseUrl: string;
  apiKey?: string;  // 内存，不入 DB；有些 /v1/models 不需要 auth 所以可选
}
interface DetectResponse {
  models: ModelInfo[];
  protocol: ProtocolInfo;
  evidence: DetectEvidence[];
}

// POST /api/run/start —— 强制 captcha
interface RunStartRequest {
  baseUrl: string;
  apiKey: string;
  models: string[];     // 已选
  publishMode: "private" | "public";
  captchaToken: string;  // 必填
}
interface RunStartResponse {
  runId: string;
  sseUrl: string;       // /api/run/:runId/stream
  expiresAt: string;    // Key 内存保留截止时间
}

// GET /api/leaderboard?family=all|openai|claude
interface LeaderboardRequest {
  family?: "all" | "openai" | "claude"; // 默认 all
  model?: string;                       // 只在对应 family 内筛选
  sort?: "leaderboard" | "latest" | "median_7d" | "trust" | "latency";
  includeInsufficient?: boolean;        // 默认 false
  q?: string;                           // 只搜 host / safe path / public model names
}

interface LeaderboardResponse {
  family: "all" | "openai" | "claude";
  title: "综合榜" | "OpenAI / GPT 系" | "Claude 系";
  scorePolicy:
    | "balanced_family_aggregation"
    | "independent_openai_family"
    | "independent_claude_family";
  rankingFormula: "latest_30_median7d_40_trust_30";
  rows: LeaderboardRow[];
  availableFamilies: Array<{
    family: "all" | "openai" | "claude";
    title: string;
    rankedCount: number;
    sampleCount: number;
  }>;
}

interface LeaderboardRow {
  relayIdPreview: string;
  family: "all" | "openai" | "claude";
  rank: number | null;                  // sample_status 非 ranked 时为 null
  host: string;
  apiRootPath: string;
  leaderboardScore: number;
  latestOverall: number;
  medianScore7d: number;
  trustScore: number;
  grade: string | null;
  sampleStatus: "ranked" | "insufficient" | "single_family_capped" | "withdrawn";
  coverageFamilyCount: 0 | 1 | 2;
  familyBreakdown?: {
    openai?: { score: number; grade: string; testCount: number; topModels: string[] };
    claude?: { score: number; grade: string; testCount: number; topModels: string[] };
  };
  testCount: number;                    // 当前 family 口径；all 为综合榜去重 run 数
  relayTotalTestCount?: number;         // 详情页/tooltip 使用，不参与当前榜单排序
  uniqueIpCount: number;                // 当前 family 口径
  uniqueAsnCount: number;               // 当前 family 口径
  lastTestedAt: string;
  topModels: string[];
}

// GET /api/run/:runId/stream (SSE)
event: dim
data: { model: "gpt-4-turbo", dim: "identity", status: "running" }
data: { model: "gpt-4-turbo", dim: "identity", status: "pass", score: 85, evidence: {...} }

event: done
data: { overallScore: 82, grade: "A", verdict: "..." }
```

---

## 8. 关键模块详解

### 8.1 维度矩阵执行器（runner.ts）

```typescript
class RunQueue {
  private running: Map<RunId, RunJob> = new Map();
  private concurrent = 1;

  async start(req: RunRequest): Promise<RunId> {
    if (this.running.size >= this.concurrent) throw new Error("QUEUE_FULL");
    const job = new RunJob(req);
    this.running.set(job.id, job);
    job.execute().finally(() => this.running.delete(job.id));
    return job.id;
  }
}

async function recoverRuns() {
  const stuck = db.prepare(
    "SELECT id FROM runs WHERE status='running' AND started_at < ?"
  ).all(Date.now() - 5 * 60 * 1000);
  for (const run of stuck) {
    db.prepare(
      "UPDATE runs SET status='failed', finished_at=?, verdict='服务重启中断' WHERE id=?"
    ).run(new Date().toISOString(), run.id);
  }
}
```

### 8.2 评分（scoring.ts）

见第 3 章。

### 8.3 上榜门槛（v4.1 升级版）

```typescript
// 取代旧版（3 次 + 2 IP + trust 40）
// v4.1 完整规则见 §13.3，这里是程序化实现
function isOnLeaderboard(relay: Relay): boolean {
  return relay.withdrawn_at === null
      && relay.test_count >= 5
      && relay.unique_ip_count >= 3
      && relay.unique_asn_count >= 2
      && relay.unique_day_count_7d >= 3
      && relay.stddev_score_7d <= 12
      && relay.trust_score >= 50;
}

// 排序得分（不再"取最新"）
function leaderboardScore(relay: Relay, recentRuns: Run[]): number {
  const latest = relay.latest_overall;
  const median7d = relay.median_score_7d ?? median(recentRuns.map(r => r.overall_score));
  const trust = relay.trust_score;
  return latest * 0.3 + median7d * 0.4 + trust * 0.3;
}
```

### 8.4 信任度算法（v4.1 加 ASN 多样性）

```typescript
function calculateTrust(relay: Relay, runs: Run[]): number {
  const sample = Math.min(relay.test_count, 50);              // 样本数，封顶 50
  const ip = Math.min(relay.unique_ip_count, 30);              // IP 数，封顶 30
  const asn = Math.min(relay.unique_asn_count * 5, 20);        // ASN 多样性（v4.1 新增），封顶 20
  const age = Math.max(0, 20 - daysSince(relay.first_seen_at) / 24);
  const vol = relay.stddev_score_7d > 12 ? -20 : 0;           // 近 7 日波动阈值从 15 收紧到 12
  return Math.max(0, Math.min(100, sample + ip + asn + age + vol));
}
```

### 8.5 测速探针

```typescript
export async function probeRelay(baseUrl: string): Promise<ProbeResult> {
  const url = new URL(baseUrl);
  const dnsStart = performance.now();
  const { address } = await dns.promises.lookup(url.hostname);
  const dnsMs = Math.round(performance.now() - dnsStart);

  const fetchStart = performance.now();
  const resp = await fetch(baseUrl, {
    method: "HEAD",
    signal: AbortSignal.timeout(5000),
    headers: { "User-Agent": randomUA() }  // 防作弊
  });
  const ttfbMs = Math.round(performance.now() - fetchStart);

  return {
    ip: address, dnsMs, tcpMs, tlsMs, ttfbMs, totalMs,
    httpStatus: resp.status
  };
}
```

---

## 9. 鉴权 / 安全 / Key 治理

### 9.1 统一脱敏函数

```typescript
// src/security/redact.ts
const KEY_PATTERN = /sk-[A-Za-z0-9_\-]{20,}|sk-or-[A-Za-z0-9_\-]{20,}|sk-ant-[A-Za-z0-9_\-]{20,}/g;

export function redactSecret(input: string): string {
  return input.replace(KEY_PATTERN, "sk-***REDACTED***");
}

const SENSITIVE_KEYS = new Set([
  "apiKey", "api_key", "authorization", "key", "sk", "x-api-key", "bearer"
]);

export function redactInObject<T>(obj: T): T {
  if (typeof obj === "string") return redactSecret(obj) as any;
  if (Array.isArray(obj)) return obj.map(redactInObject) as any;
  if (obj && typeof obj === "object") {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [
        k, SENSITIVE_KEYS.has(k) ? "***" : redactInObject(v)
      ])
    ) as any;
  }
  return obj;
}
```

### 9.2 必须覆盖的 7 个挂载点

1. **pino logger 配 `redact: { paths: ["*.apiKey", "req.headers.authorization"] }`**
2. **unhandledrejection handler** 里 wrap error
3. **SSE handler** 写 `data:` 前对 payload `redactInObject`
4. **DB 写入前**检查 evidence_json 不含 key
5. **process.on("uncaughtException")** 拿到的 error 要 redact 后才打印
6. **反代 access log** 通过 env 关掉 body 记录
7. **任何 throw 出去的 Error.message** 都走 redact

### 9.3 fuzz 测试

写一个 fuzz 测试，**故意**把 Key 散落在 10 个地方，验证 redact 后**全部**消失。

### 9.4 Turnstile 集成

```typescript
// src/captcha/turnstile.ts
export async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      secret: process.env.TURNSTILE_SECRET_KEY!,
      response: token,
      remoteip: ip
    })
  });
  const data = await resp.json();
  return data.success === true;
}
```

### 9.5 IP 限速

```typescript
// src/web/middleware/rate-limit.ts
class TokenBucket {
  private tokens: Map<string, Bucket> = new Map();
  
  take(key: string, capacity: number, refillRate: number): boolean {
    const now = Date.now();
    const bucket = this.tokens.get(key) ?? { tokens: capacity, lastRefill: now };
    const elapsed = (now - bucket.lastRefill) / 1000;
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillRate);
    bucket.lastRefill = now;
    if (bucket.tokens < 1) { this.tokens.set(key, bucket); return false; }
    bucket.tokens -= 1;
    this.tokens.set(key, bucket);
    return true;
  }
}
```

---

## 9.5 baseUrl 隐私治理（v4.1 新增）

Key 治理是基础，但 **baseUrl 本身**也可能是敏感信息：
- 内部代理：`http://192.168.1.100:8080/v1` — 内网 IP
- 企业网关：`https://ai-gw.corp.example.com/llm/v1` — 公司域名
- VPN 出口：`https://us-ny-vpn.office.example.com/openai/v1` — 暴露办公地点

**v4.1 baseUrl 治理清单**：
1. **默认私密检测**（publishMode = private）—— 写入 `runs` 表，`relay_id` 可空（**不强制建 relay 行**）
2. **公开上榜需显式同意**——切到"公开进入天梯"时弹确认卡（见 §10.5）
3. **baseUrl 脱敏展示**：天梯列表显示 `host`；当同 host 存在多个 API root 时显示安全 path（如 `/v1`、`/openai/v1`），不显示 query / fragment
4. **撤回机制**：DB 字段 `runs.withdrawn_at` + `runs.withdraw_reason` + `relays.withdrawn_at`（整体撤回）
5. **公开 view**：`relays` 表的 leaderboard view 只 join `runs WHERE publish_mode = 'public' AND withdrawn_at IS NULL`

**私密 run 的"二选一"已解决**（v4.1 修）：
- 旧 schema：`runs.relay_id NOT NULL REFERENCES relays(id)` → 强制要求 relay 行存在
- v4.1 修：把 `relay_id` 改为**可空**（`INTEGER REFERENCES relays(id)` 无 NOT NULL）
- 私密 run：`relay_id = NULL`，但 `base_url_hash` 仍然记录（用于用户回看自己的历史）
- 公开 run：先 upsert relays 行（按 base_url_hash），再写 runs（relay_id = relays.id）
- 上榜 view 强制要求 `relay_id IS NOT NULL`（保证有聚合行）

**schema 补强**（v4.1 调整，完整版见 §6）：

```sql
-- runs.relay_id 改为可空
ALTER TABLE runs ALTER COLUMN relay_id DROP NOT NULL;

-- runs 加撤回字段
ALTER TABLE runs ADD COLUMN withdrawn_at TEXT;
ALTER TABLE runs ADD COLUMN withdraw_reason TEXT;

-- runs 加 ASN 字段（trust_score 计算用）
ALTER TABLE runs ADD COLUMN client_asn TEXT;

-- relays 加 v4.1 治理字段
ALTER TABLE relays ADD COLUMN api_root_path TEXT NOT NULL DEFAULT '/v1';
ALTER TABLE relays ADD COLUMN canonical_version TEXT NOT NULL DEFAULT 'v1';
ALTER TABLE relays ADD COLUMN latest_run_at TEXT;
ALTER TABLE relays ADD COLUMN median_score_7d INTEGER DEFAULT 0;
ALTER TABLE relays ADD COLUMN unique_ip_count_7d INTEGER DEFAULT 0;
ALTER TABLE relays ADD COLUMN unique_asn_count INTEGER DEFAULT 0;
ALTER TABLE relays ADD COLUMN unique_day_count_7d INTEGER DEFAULT 0;
ALTER TABLE relays ADD COLUMN stddev_score_7d INTEGER DEFAULT 0;
ALTER TABLE relays ADD COLUMN withdrawn_at TEXT;
ALTER TABLE relays ADD COLUMN withdraw_reason TEXT;

-- 公开排行榜 view（v4.1 严格上榜门槛 + 排序算法）
-- 完整 SQL 见 §6 末尾
```

---

## 10. UI / 交互设计

### 10.1 设计语言

- **主题模式**：浅色 / 黑色 / 系统，默认 `system`
- **黑色主题**：专业、可信、与"检测"语义匹配，是产品主视觉
- **浅色主题**：用于办公环境和长时间阅读，保持同一套信息密度
- **系统主题**：跟随 `prefers-color-scheme`，用户切换后写入 localStorage
- **3 Tab 横向导航**（不是 sidebar）
- **JetBrains Mono** 接管所有数据
- **Inter** 负责标题与正文
- 颜色：翡翠绿 #00d488（主色）+ 紫电 #a78bfa（辅色）+ 琥珀 #fbbf24（警告）+ 玫红 #fb7185（危险）
- 主题切换：顶栏右侧三段式 segmented control（浅色 / 黑色 / 系统）
- 玻璃拟态 backdrop-filter blur(20px)
- 流光扫光
- 数字滚动 + 圆环 stroke 动画
- 响应式：1480 / 980 / 720 三档

### 10.2 6 个核心页面（设计稿全部覆盖）

1. **首页（home）** — baseUrl + Key 输入 / 探测模型 / 多选 / 发布模式 / Turnstile / 开始测试
2. **测试中（running）** — 进度条 + 6 维 × N 模型矩阵（实时 SSE）
3. **结果（result）** — 综合分 + 等级 + 风险等级 + 6 维明细 + 子检测项详情 + 雷达 + verdict + 分享
4. **天梯（leaderboard）** — 综合榜 / OpenAI-GPT 系 / Claude 系 + 筛选 + 搜索 + 高风险观察
5. **详情（detail）** — 综合分 + 6 维雷达 + 测速卡（DNS/TCP/TLS/TTFB + 多节点曲线）+ 历史时间线
6. **官方状态（official）** — 3 Provider Tab（OpenAI/Claude/Gemini）+ 99.x% + 组件状态 + 事件

### 10.2.1 结果页子检测项交互

mockup 主流程和 6 维布局不需要推翻，但结果页必须增加**子检测项详情层**，否则用户看不到具体 evidence，难以判断"为什么给这个分"。

**交互规则**：
- 默认展示 6 个大维度分数。
- 点击任一维度行，展开该维度下的子检测项。
- 子检测项显示：名称、状态、摘要、latency、关键 evidence。
- 原始返回片段默认折叠，点击后展开；内容必须脱敏并截断。
- Embeddings 作为"附加端点"单独展示，不参与默认总分。

**结果页结构**：

```text
6 维度明细
  协议兼容 96   [展开]
    ✓ 模型列表校验       /v1/models 200，17 models
    ✓ 协议一致性         /chat/completions 200
    ✓ 响应结构           choices/message/content OK
    ✓ Usage Token 校验   usage.total_tokens exists
    ✓ 流式响应校验       SSE chunks OK
    ! 错误体格式校验     401 body 缺少 error.type

  声明可信度 82 [展开]
    ✓ 目标模型存在
    ! 模型别名风险
    ? fingerprint 缺失
    ...
```

### 10.2.2 天梯榜单交互

结论：天梯需要保留 **综合榜**，并拆出 **OpenAI / GPT 系** 和 **Claude 系** 两个独立族榜。综合榜用于第一眼判断中转站整体质量；族榜用于真实接入决策。OpenAI / GPT 系和 Claude 系的能力、协议习惯、tool/JSON 支持、延迟区间不同，只做一个混排榜会误导用户，也会让某个模型族的高分遮住另一个模型族的风险。

**页面内二级 Tabs**：

```text
综合榜 | OpenAI / GPT 系 | Claude 系
```

注意：这里不是"只分两个榜单"。正确结构是 **三榜并存**：

1. **综合榜**：给用户第一眼判断中转站整体质量。
2. **OpenAI / GPT 系榜**：给要接 OpenAI SDK / GPT 模型的人做接入判断。
3. **Claude 系榜**：给要接 Claude / Claude Code 风格任务的人做接入判断。

综合榜不能被删除，否则用户无法横向比较"这个中转站整体靠不靠谱"；GPT / Claude 分榜也不能缺，否则综合分会掩盖模型族短板。

**榜单口径**：

| 榜单 | 统计口径 | 用途 | 默认展示 |
|---|---|---|---|
| 综合榜 | `family = all`，按模型族均衡聚合该 relay 的 GPT + Claude 有效公开测试；不做简单样本平均 | 看中转站整体质量、短板和覆盖面 | 显示 `GPT xx / Claude xx / 覆盖族数` |
| OpenAI / GPT 系 | `family = openai`，只统计 GPT/OpenAI-like 模型 | 判断是否适合接 OpenAI SDK / GPT 模型 | 显示 GPT 模型、OpenAI 协议兼容、tool/json 表现 |
| Claude 系 | `family = claude`，只统计 Claude-like 模型 | 判断是否适合 Claude Code / Claude API 风格任务 | 显示 Claude 模型、长输出、多轮、stream 兼容表现 |

**交互规则**：
- 进入天梯默认显示综合榜。
- 榜单切换控件用 3 张横向模式卡，而不是一个普通 select：每张卡展示榜单名、统计范围、排序口径和 family 标识。
- 切换榜单时，不是简单隐藏表格行，而是请求对应 `family` 的独立榜单数据、独立排名和独立分数。
- URL 状态要可分享：建议 `#leaderboard?family=all|openai|claude`；从榜单行进入详情时把当前 family 带到详情页。
- 切换到 GPT 榜后，模型筛选只显示 GPT / OpenAI-like 模型。
- 切换到 Claude 榜后，模型筛选只显示 Claude-like 模型。
- 切换 family 时，模型筛选重置为"全部当前族模型"；搜索词和排序方式保留，方便横向比较。
- 榜单标题下方必须显示当前口径说明：`family=all · balanced aggregation`、`family=openai · independent ranking`、`family=claude · independent ranking`。
- 表头/指标随 family 变化：综合榜显示 `覆盖族 / 独立 IP` 与 `GPT xx / Claude xx` 摘要；GPT 榜显示 `GPT 覆盖 / 独立 IP`；Claude 榜显示 `Claude 覆盖 / 独立 IP`。
- 排名数字只给 `sample_status = ranked` 的行；样本不足行显示 `OBS`，不参与正式排名号连续性。
- 同一个 `canonical_base_url_hash` 可以同时出现在综合榜、GPT 榜、Claude 榜，但每个榜单分数独立。
- 榜单行显示当前 family 的 `leaderboard_score / latest / median_7d / trust / test_count / unique_ip / unique_asn / last_tested_at`，其中 `test_count` 不是 relay 全站总次数。
- 综合榜行必须展示 `GPT 94 / Claude 91` 这类 family 摘要，帮助用户判断短板。
- 综合榜行的"测试数"显示综合榜去重 run 数，并在子文案展示 `GPT n / Claude n`；GPT/Claude 榜只展示对应族的测试数。
- 样本不足的 relay 默认不参与排序；用户打开"显示样本不足"后可以看到，但行内必须打 `样本不足` 标签，且不授予 S/A 等正式等级。
- GPT-only 或 Claude-only 的 relay 可以出现在综合榜，但必须显示 `单族覆盖`，并对综合榜 `trust_score` 做封顶，避免单族 relay 占据综合榜顶部。
- 榜单搜索只匹配脱敏后的 host / 安全 path / 已公开模型名，不匹配原始 query、fragment 或 API Key。
- 点击榜单行进入详情页，详情页默认保持当前 family 口径；用户可以在详情页继续切换综合 / GPT / Claude。
- 从 GPT 榜进入详情页时，详情页默认展示 GPT 族的 6 维、测速和历史；从 Claude 榜进入则默认展示 Claude 族。详情页顶部提供同样的 family 二级 Tab，切换时 URL 保留 `?family=` 或 hash 状态。
- 高风险观察榜也按 family 分开：GPT 风险不混入 Claude 风险，综合详情只汇总并标出来源 family。

**综合榜聚合规则**：

综合榜不能用所有公开测试样本直接平均，否则 GPT 样本多的中转站会自然压过 Claude 风险。综合榜按模型族先聚合、再均衡合成：

```typescript
type FamilyCoverage = {
  openai?: RelayFamilyScore;
  claude?: RelayFamilyScore;
};

function overallFamilyBalancedScore(score: FamilyCoverage): number {
  const families = [score.openai, score.claude].filter(Boolean);
  if (families.length === 0) return 0;

  const average =
    families.reduce((sum, item) => sum + item!.leaderboard_score, 0) / families.length;

  // 单族覆盖可上综合榜，但置信度和等级要受限。
  const coveragePenalty = families.length === 1 ? 0.92 : 1;
  return Math.round(average * coveragePenalty);
}
```

**综合榜等级限制**：

| 覆盖情况 | 是否显示 | 限制 |
|---|---|---|
| GPT + Claude 都达上榜门槛 | 是 | 正常排序与授级 |
| 只有 GPT 达门槛 | 是 | 标记 `单族覆盖`，最高等级 A，`trust_score` 封顶 75 |
| 只有 Claude 达门槛 | 是 | 标记 `单族覆盖`，最高等级 A，`trust_score` 封顶 75 |
| 任一族样本不足 | 默认隐藏 | 打开"显示样本不足"后展示，标记 `样本不足`，不授正式等级 |

**不要做**：
- 不把 GPT 和 Claude 模型按单次 run 混在一起直接排序。
- 不用某个 family 的高分覆盖另一个 family 的风险。
- 不在 Claude 榜展示 GPT-only 中转站，除非用户打开"显示样本不足"。
- 不让综合榜变成 OpenAI 榜的复制品。
- 不把 `family=openai` / `family=claude` 做成前端过滤按钮；后端必须返回独立聚合后的 `relay_family_scores`。

### 10.3 顶栏布局（locked）

```
[logo relay-check v4.0]    [首页] [天梯排行] [官方 API 状态]    (空)
```

- 顶栏 52px 高
- 1 行 sticky（不再多 48px 的 tabs 行）
- Tab 居中（grid 3 列：1fr auto 1fr）
- 高亮：圆角背景 + 底部 24px 渐变下划线 + glow

### 10.4 首页两列布局

**左 1.4fr · 主操作**：
- 顶部"PROBE PREVIEW"4 单元格（综合分 82 / 通过 7 / 警告 2 / 耗时 6）
- baseUrl + Key 输入（48px 高，SVG 图标 prefix）
- 独立"探测模型"主按钮（52px 高，扫光）
- 模型列表（带"存疑"标签的 premium-gpt-4）
- 发布模式切换（私密 / 公开，默认私密）
- Turnstile 验证卡
- 表单底部："🔒 Key 未被保存 · 测试完成后请删除"（内嵌灰字）

**右 1fr · 实时数据**：
- 实时统计卡（24h live）：今日检测 347 / 平均信任 87% / 高风险发现 23 / 总中转站 1247
- 高风险观察榜：3 行 mock（anon-llm.tk 38 E / cheap-relay.cn 52 D / mirror-x.com 68 C），统一使用"高风险 / 多次声明可信度失败"，不做"真假"判定

### 10.5 公开上榜确认卡（v4.1 关键 UX）

切到"公开进入天梯"时**弹黄色确认卡**（不是 alert 弹窗），明确告知用户将公开的字段：

> ⚠️ **公开上榜意味着**：你的中转站**域名、协议类型、最新得分、6 维明细、最近测试时间戳**将出现在公开天梯上。即使不存 API Key，**baseUrl hash 也是可关联的**（同地址多用户能被识别为同一中转站）。内部代理 / 企业网关 / VPN 出口请保持私密。

**撤回**：任何 run_id 都能"从公开榜单删除"，DB 字段 `runs.withdrawn_at` + `runs.withdraw_reason` 就位。

---

## 11. 测速（天梯详情页的连接测速）

### 11.1 两种模式

| 模式 | 触发 | 数据 | 用途 |
|---|---|---|---|
| **A: 用户测速** | 进详情页自动触发 + 手动"重新测速" | 后端 fetch 3 次取最快 | "我此刻用这个中转站多快" |
| **B: cron 测速** | 后端每 15 分钟对 top50 跑 | 24h/7d/30d 历史曲线 | 反映时间维度 + 多节点 |

### 11.2 测速字段

```typescript
{
  probedAt: "2026-06-06T18:50:00Z",
  probeFrom: "ip-1.2.3.4 (阿里云·上海)",
  target: "https://api.example.com/v1/models",
  ip: "203.0.113.42",
  httpStatus: 200,
  dnsMs: 23, tcpMs: 45, tlsMs: 67, ttfbMs: 178, totalMs: 245,
  downloadKbps: 1200,
  isColdStart: true
}
```

### 11.3 不混进天梯总分

测速是**网络层**的，天梯得分反映**质量**。两者**并列展示，不混算**——海外中转站不因延迟吃亏。

### 11.4 节点配置

- **CF Worker 边缘**（最便宜，全球 200+ 节点）
- **国内 VPS**（阿里云·上海，~50 元/月）
- 最低成本：只用 CF Worker

---

## 12. 官方 API 状态

### 12.1 3 个 provider（不做更多）

- **OpenAI**（status.openai.com）
- **Anthropic Claude**（status.anthropic.com）
- **Google Gemini**（status.google.com / statuspage.io）

### 12.2 数据流

```
cron every 5min:
  for provider in [openai, claude, gemini]:
    fetch(statuspage.io JSON)
    parse { overall, components, incidents, uptime_30d }
    upsert into official_status table

GET /api/official:
  优先返回内存缓存（60s）
```

### 12.3 页面布局

```
[OpenAI]  [Claude]  [Gemini]   ← 横线 Tabs
  ↓
✓ OPERATIONAL · 99.98% (30 日)
  组件状态行 × 4（每行 3 列）
  30 日 uptime 曲线
  近期事件
```

---

## 13. 防作弊 / 信任度治理

### 13.1 限速

| 端点 | 限制 |
|---|---|
| `/api/detect` | 1/30s/IP（**不要 captcha**，只限速保护） |
| `/api/run/start` | 1/5min/IP，1/小时/baseUrl（**必须 captcha**） |
| `/api/relay/:hash/probe` | 1/10s/IP |

### 13.2 Turnstile 强制

后端二次校验，失败 3 次封 IP 1h。

### 13.3 上榜门槛（v4.1 升级版）

"取最新值排序"太容易被刷，改为**多维治理**：

**有效测试次数定义**：

只有满足以下条件的 run 才能计入 `test_count`、`unique_ip_count`、`unique_asn_count`、`median_score_7d` 和 `stddev_score_7d`：

```text
publish_mode = public
∧ status = done
∧ captcha_ok = true
∧ withdrawn_at IS NULL
∧ overall_score IS NOT NULL
∧ relay_id IS NOT NULL
```

不计入有效测试次数：

```text
private run
failed / cancelled / timeout run
withdrawn run
captcha 异常 run
明显重复刷测 run
```

```
test_count         ≥ 5          // 至少 5 次测试
∧ unique_ip_count  ≥ 3          // 至少 3 个独立 IP
∧ unique_asn_count ≥ 2          // 至少 2 个不同 ASN（防同一机房刷分）
∧ unique_day_count ≥ 3          // 近 7 天测试天数 ≥ 3（防一次性刷分）
∧ stddev_score_7d  ≤ 12         // 近 7 日得分波动不能太大（防突然飙升）
∧ trust_score      ≥ 50         // 信任度 50+
∧ is_withdrawn     = false      // 未被撤回
```

### 13.4 排序算法（不再"取最新"）

```typescript
function leaderboardScore(score: RelayFamilyScore): number {
  // 1. 最新一次得分（权重 30%）—— 反映当前表现
  const latest = score.latest_overall;
  // 2. 近 7 天中位数（权重 40%）—— 抗单次刷分
  const median7d = score.median_score_7d;
  // 3. 信任度（权重 30%）—— 综合样本多样性
  const confidence = score.trust_score;
  return latest * 0.3 + median7d * 0.4 + confidence * 0.3;
}
```

**family 维度**：

```typescript
type LeaderboardFamily = "all" | "openai" | "claude";

// all: GPT + Claude 的公开有效 run 聚合
// openai: 仅 GPT/OpenAI-like 模型的公开有效 run
// claude: 仅 Claude-like 模型的公开有效 run
```

**family 聚合更新流程**：

```typescript
async function updateLeaderboardAfterPublicRun(run: PublicRun) {
  const relay = await upsertRelayByCanonicalBaseUrl(run.canonicalBaseUrl);
  await insertRun(relay.id, run);

  // 先更新独立族榜。一个 run 里可能同时包含 GPT 和 Claude 模型。
  for (const family of ["openai", "claude"] as const) {
    const familyModels = run.models.filter(model => model.family === family);
    if (familyModels.length > 0) {
      await recomputeRelayFamilyScore(relay.id, family);
    }
  }

  // 再由 openai/claude 两个族榜合成综合榜。
  await recomputeBalancedAllScore(relay.id);
}
```

**实现红线**：
- `family=all` 不是 `WHERE family IN ('openai','claude')` 后按样本直接平均。
- `family=openai` / `family=claude` 不读另一族模型的 run_model_dimensions。
- 刷新最新值时只刷新被本次 run 影响的族榜，再刷新 `all`。
- 如果某族被撤回或样本不足，`all` 必须同步重新计算覆盖族数量、等级封顶和 trust 封顶。

**为什么 7d median 占 40% 最大**：
- 单次刷高分无法影响中位数
- 凌晨批量跑无法突破 median 阈值
- "恶意刷低分攻击对手"反而让自己的 7d 中位数变低

### 13.5 trust_score 公式

```
trust = min(test_count, 50)        // 样本数，封顶 50
     + min(unique_ip_count, 30)    // IP 数，封顶 30
     + min(unique_asn_count * 5, 20) // ASN 多样性，封顶 20（v4.1 新增）
     + max(0, 20 - age/24)         // 新鲜度，封顶 20
     - (stddev_score_7d > 12 ? 20 : 0) // 近 7 日波动惩罚（v4.1 阈值从 15 收紧到 12）
     - 举报惩罚
```

### 13.6 撤回机制（v4.1 强化）

任何 run_id 都能"从公开榜单删除"：
- `runs.withdrawn_at` 时间戳
- `runs.withdraw_reason` 原因
- 撤回的 relay 立即从 leaderboard 视图消失
- 提供"撤回审核"后台（v4.1 暂不做 UI，但 DB 字段先就位）

### 13.7 请求数精确估算（v4.1 修正）

旧估"~18 请求"对 standard 套件 × N 模型过于乐观。按维度展开精确计算：

| 维度 | quick 请求数 | standard 请求数 | deep 请求数 | agent 请求数 | 说明 |
|---|---:|---:|---:|---:|---|
| 协议兼容 | 5 | 6 | 6 | 6 | `/models`、chat、响应结构、stream、错误体；高阶档位继承 standard 协议覆盖 |
| 声明可信度 | 3 | 5 | 5 | 5 | 目标模型存在、别名风险、fingerprint、行为、风格 |
| 核心能力 | 4 | 7 | 14 | 10 | 指令遵循 / 多轮 / 长上下文 / coding；agent 加 shell 输出理解和 patch 生成 |
| 结构化与工具 | 6 | 9 | 12 | 10 | json_mode、json_schema、function calling；agent 加计划 JSON |
| 稳定性 | 3 | 5 | 18 | 5 | deep 加重复稳定性和路由漂移探针 |
| 性能与用量 | 1 | 2 | 6 | 3 | usage token + latency/TTFT；高阶档位记录更多延迟样本 |
| 附加端点 | 0 | 1 | 1 | 0 | embeddings / responses 可选探针，不计入默认总分 |
| **单模型合计** | **22** | **35** | **62** | **28** | quick/standard 保持 v4.1 成本口径；deep/agent 为新增高阶档位 |
| **3 模型合计** | **66** | **105** | **186** | **84** | 四档估算在 CLI/Web/报告中统一展示 |

**suite 默认值**：
- **quick**：每个模型 22 请求，~5-7 分钟，3 模型 → 66 请求
- **standard**：每个模型 35 请求，~10-15 分钟，3 模型 → 105 请求
- **deep**：每个模型 62 请求，~10-20 分钟，3 模型 → 186 请求
- **agent**：每个模型 28 请求，~4-8 分钟，3 模型 → 84 请求

**mockup / UI 展示**：

```
[预算预估]
quick    | 66 请求  | ~5-7 min    | ~$0.03
standard | 105 请求 | ~10-15 min  | ~$0.07
deep     | 186 请求 | ~10-20 min  | higher cost
agent    | 84 请求  | ~4-8 min    | smoke cost
```

**对应实现**：

```typescript
function estimateRequests(models: string[], suite: "quick" | "standard" | "deep" | "agent"): EstimateBreakdown {
  const perModel = { quick: 22, standard: 35, deep: 62, agent: 28 }[suite];
  return {
    requestCount: models.length * perModel,
    tokenCount: models.length * perModel * 800,  // 估算每请求 800 token
    estimatedDuration: models.length * ({ quick: 2, standard: 4, deep: 8, agent: 3 }[suite]) * 60_000,
    estimatedCost: models.length * perModel * 0.0000006  // gpt-4 近似价
  };
}
```

**mockup 文案**：
- 首页 est-strip 改为 suite 选择器：`quick 66 req` / `standard 105 req` / `deep 186 req` / `agent 84 req`（不是固定 18）
- 避免用户预期"应该 5 分钟完"但实际跑 15 分钟

---

## 14. 实施计划

### 阶段 1：首页交互 mock + CLI 检测（3-4 天）

- 重构 mockup v4.1（含发布模式切换 / 风险等级卡 / 6 维雷达）
- CLI 跑 6 维检测（mock client）
- 结果 JSON schema（每条结论带 evidence）

### 阶段 2：评分模型 + 6 维实现（3-4 天）

- `src/core/scoring.ts`（加权 + 封顶）
- `src/core/dimensions/*.ts` × 6
- 单测覆盖每个维度
- 集成测试：完整 run → JSON 输出

### 阶段 3：Hono + SQLite + API（3-4 天）

- 装依赖（Hono + better-sqlite3 + node-cron + pino）
- `src/db/` 4 个文件 + 迁移
- `src/web/server.ts` 改 Hono
- 8 个端点 + SSE
- Turnstile 集成
- IP 限速

### 阶段 4：天梯 + 详情（3-4 天）

- 显式发布模式（private/public）
- `src/leaderboard/ranker.ts` + 信任度
- `relay_family_scores` 聚合 + 综合榜/GPT榜/Claude榜切换
- `/leaderboard` 页面
- `/relay/:hash` 详情页
- 历史时间线

### 阶段 5：测速 + 官方状态（2-3 天）

- `src/probe/tcp.ts`（DNS/TCP/TLS/TTFB）
- cron 调度（15min）
- 多节点配置
- `src/official/statuspage.ts`
- cron 5min 拉取 + 60s 缓存

### 阶段 6：打磨 + 部署（2-3 天）

- 红色actSecret 全链路覆盖 + fuzz 测试
- E2E 测试
- Dockerfile
- 文档（README + CONTRIBUTING）

**合计 17-23 天**（单人 / 中等强度）。

---

## 15. 风险与不做的事

### 15.1 风险

| 风险 | 应对 |
|---|---|
| Turnstile 国内被墙 | 提供"图片滑块"备选（v4.1） |
| better-sqlite3 编译失败 | 用 `bun:sqlite` 备选 |
| 中转站限流 | 单 run 串行，不加重试（避免假数据） |
| 6 维误判 | 封顶规则 + confidence 字段 + inconclusive 显式列出 |
| 单机性能不够 | 日活过 1k 才考虑多机 / LiteFS |
| 中转站伪造 fingerprint | 多探针独立打分，至少 3 个一致才升级结论 |
| 默认上榜的隐私问题 | 显式发布模式 + 默认私密 |

### 15.2 显式不做

- 用户注册 / 登录
- Key 加密存储（绝对不存）
- 实测所有模型（只做 gpt + claude）
- 实测所有 provider（官方只做 3 个）
- 实时多人协作
- 计费 / 收费
- 移动端 App
- 多语言 i18n

---

## 16. 设计稿说明

文件：`docs/relay-check-v4-mockup.html`（约 130 KB / 单文件无运行时依赖）

### 16.1 6 个路由

| 路由 | URL hash | 用途 |
|---|---|---|
| home | `#home` | 检测页（输入 + 探测后出现模型列表 + 多选 + 发布模式 + Turnstile） |
| running | `#running` | 测试进行中（实时进度 + 6 维 × N 模型矩阵，**18 格**） |
| result | `#result` | 测试结果（综合分 + 风险等级 + 6 维 + verdict + 分享） |
| leaderboard | `#leaderboard` / `#leaderboard?family=openai` / `#leaderboard?family=claude` | 天梯排行（综合榜 / OpenAI-GPT 系 / Claude 系 + latest + 7d median + trust 排序） |
| detail | `#detail` | 中转站详情（含测速 + 历史时间线） |
| official | `#official` | 官方 API 状态（OpenAI/Claude/Gemini） |

### 16.2 设计语言

- 主题：浅色 / 黑色 / 系统，顶栏右侧三段式切换
- 默认：`system`，跟随 `prefers-color-scheme`
- 黑色：`--bg-0: #07090d`
- 浅色：`--bg-0: #f6f8fb`
- 主色：翡翠绿 `#00d488`
- 辅色：紫电 `#a78bfa`
- 警告：琥珀 `#fbbf24`
- 危险：玫红 `#fb7185`
- 字体：**系统字体 stack 兜底**（`"Inter", -apple-system, "PingFang SC", "Microsoft YaHei", system-ui` / `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`），**移除 Google Fonts 外链**避免国内加载/隐私问题
- 自托管字体占位已留（`docs/static/fonts/*.woff2` + `@font-face` 注释保留）
- 玻璃拟态 + 流光扫光 + 数字滚动 + 圆环 stroke 动画

### 16.3 怎么打开

直接双击 `relay-check-v4-mockup.html`，或在 WorkBuddy preview 工具里打开。

### 16.4 可玩的交互

**首页 7 态状态机（v4.1 新增）**：
1. **idle** — 看到表单 + 灰色"尚未探测"提示
2. **probing** — 点"探测模型" → 黄色 + 旋转箭头
3. **detected** — 1.5s 后显示 4 个模型，**全部默认不选**
4. **selecting** — 勾选模型（≥1 才能继续）
5. **publish-mode** — 选私密/公开（切到公开弹确认卡）
6. **captcha** — Turnstile 卡显示 + 通过
7. **running** — 跳到 running 路由开始 6 维 × 3 模型 = **18 格**矩阵

**其他交互**：
- 点表格行 → 跳 detail
- 天梯页三张榜单模式卡：综合榜 / OpenAI-GPT 系 / Claude 系；切换后表格、指标、模型筛选、口径说明同步变化
- 切换"私密 / 公开" → 黄色确认卡（"公开上榜意味着..."）
- 天梯三榜不是筛选器：切换后 `#leaderboard?family=all|openai|claude`、模型筛选项、表头、测试数口径和详情页默认 family 都同步变化
- 切换"浅色 / 黑色 / 系统" → `html[data-theme]` 更新并记住选择
- 数字滚动到位（800-1000ms ease-out）
- 鼠标 hover 在主卡 → 流光划过
- 圆环 stroke 动画（1.2s）
- 按 ESC 回首页
- 改窗口宽度看响应式（1480/980/720）

### 16.5 关键文案核对清单

- ✅ "6 维"（不是 10 维）
- ✅ "3 模型 / 6 维 / 总 18 项"
- ✅ 请求数按 suite 动态估算（3 模型：quick 66 / standard 105 / deep 186 / agent 84 请求）
- ✅ "声明可信度 · premium-gpt-4 · 高风险"
- ✅ 不出现"知识截止 / 上下文窗口 / 安全拒答 / 推理深度 / 工具调用真实"
- ✅ 不出现"fake-gpt-4 / 判真伪 / 100% 风险"
- ✅ 模型列表默认全不选（探测后）
- ✅ 公开上榜确认卡文案完整

---

## 17. 评审记录

### 17.1 v4 评审（2026-06-06）

**评审反馈（用户原始 6 点）**：

1. "识别掺假"不能靠 identity/fingerprint 做主结论 → **改为"模型声明可信度 + 风险等级 + confidence"**
2. 排行榜必须显式同意发布 → **测试前加发布模式选择，默认私密**
3. Key 安全描述不够完整 → **redactSecret() 统一函数 + 7 个挂载点 + fuzz 测试**
4. 拒绝前端框架但交互复杂度上来了 → **至少拆 static/client.ts + components/**
5. SQLite 并发治理 → **内存 job queue + 短事务 + restart 恢复**
6. 维度太多 → **收敛到 6 维 + 4 条封顶规则**

**实施顺序重排**：
- 旧：先上完整 Hono + DB + 10 维 + 排行
- 新：先 mock + 评分 + 6 维 → JSON schema → SQLite + 天梯 → 官方状态 + 测速

### 17.2 v3 → v4 主要变化

| 维度 | v3 | v4 |
|---|---|---|
| 导航 | 左侧 sidebar（7 路由） | 3 Tab 横线（首页/天梯/官方） |
| 检测维度 | 7 项 | **6 维 + 4 条封顶规则** |
| 风险结论 | "真假 gpt-4" | **风险等级 + confidence + evidence + inconclusive** |
| 天梯发布 | 默认收集 | **显式同意，默认私密** |
| Key 治理 | "不保存" | **redactSecret 7 个挂载点** |
| 详情页测速 | 没做 | **DNS/TCP/TLS/TTFB 4 步 + 多节点曲线** |
| 官方状态 | 顶部 tabs | 页面级横线 tabs |

### 17.3 v4.1 评审（2026-06-06，治理级收敛）

**评审反馈（用户 7 大问题）**：

1. **6 维 vs 10 维不一致** — 文档锁了 6 维，HTML 还残留 10 维文案
2. **首页交互没符合核心流程** — 打开就有 4 个模型默认 3 个选中，违反"探测后才出现 + 默认不选"
3. **Detect API 要 captcha 破坏低门槛** — 用户看主页就被 Turnstile 挡，跳出
4. **识别掺水的证据太轻率** — fingerprint/9.11/9.9 都是弱探针，强结论风险
5. **天梯排行易被操纵** — "取最新"是反 trust 的设计
6. **Key 治理完整但缺 baseUrl 隐私** — 内部代理 / 企业网关 / VPN 出口也是敏感
7. **mockup 偏展示型 + Google Fonts 隐私问题** — 真正工作台被挤压，外链字体国内加载/隐私风险

**v4.1 收敛动作（全部落地）**：

| # | 动作 | 落地位置 |
|---|---|---|
| 1 | mockup 全局清扫到 6 维 | `relay-check-v4-mockup.html`（grep 验证 0 处残留） |
| 2 | 首页加 7 态状态机（idle/probing/detected/captcha/running/result/failed） | mockup JS |
| 3 | 模型列表改"探测后出现 + 默认全不选" | mockup HTML + JS |
| 4 | 探测按钮和开始测试按钮加状态联动 | mockup JS |
| 5 | Detect API 去掉 captchaToken，Run/Start 保留 | §7.1 |
| 6 | 天梯排序升级：latest×30% + 7d median×40% + trust×30% | §13.4 |
| 7 | 上榜门槛升级：test≥5 / IP≥3 / ASN≥2 / 7d 天数≥3 / stddev≤12 | §13.3 |
| 8 | 风险等级文案统一：低/中/高风险 + confidence + inconclusive | §2.2 + §16.5 |
| 9 | 强结论触发条件文档化（3+IP ∧ 5+test ∧ ≥3维 ∧ conf≥80） | §2.2 |
| 10 | baseUrl 隐私确认卡设计 + 撤回机制 | §9.5 + §10.5 |
| 11 | Google Fonts 换本地/系统字体（64 处 fallback） | mockup CSS |
| 12 | 18 格矩阵（6 维 × 3 模型）替换 30 格 | mockup running route |
| 13 | 吸收外部 smoke test 细项为子检测项，不改 6 大维度 | §2.1.1 + result 子检测项详情 |

**关键文案核对清单（v4.1）**：
- ✅ "6 维 / 6 维度明细 / 6 维雷达 / quick 66 / standard 105 / deep 186 / agent 84 请求"
- ✅ "声明可信度 · premium-gpt-4 · 高风险"
- ❌ 绝不再出现："10 维" / "知识截止" / "上下文窗口" / "安全拒答" / "推理深度" / "工具调用真实" / "能力真实性"
- ❌ 绝不再出现："fake-gpt-4" / "判真伪" / "100% 风险" / "高度疑似掺水"

### 17.4 后续待办

- ⏳ 进入代码实现（阶段 1-6，17-23 天）
- ⏳ 真实联调：跑通一次完整 run，从 detect → start → SSE → result
- ⏳ fuzz 测试 redactSecret
- ⏳ 部署文档 + Dockerfile
- ⏳ 撤回机制 UI（DB 字段已就位，UI v4.1 暂不做）
- ⏳ 自托管 woff2 字体（CSS 占位已留，需补字体文件）

---

> 文档维护：本文件随实施过程持续更新，关键设计决策需记录在 §17 评审记录。
