import type { OfficialProviderStatus } from "./types.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

type ProviderName = OfficialProviderStatus["provider"];
type OfficialState = OfficialProviderStatus["state"];
type ComponentState = OfficialProviderStatus["components"][number]["status"];
type EventState = OfficialProviderStatus["events"][number]["status"];

export interface ProviderConfig {
  provider: ProviderName;
  url: string;
  incidentsUrl?: string;
  uptimeUrl?: string;
  componentAllowList?: string[];
  eventKeywords?: string[];
  uptimeLabels?: string[];
  fallbackComponents: string[];
  baselineLatencyMs: number;
}

export interface OfficialStatusProvider {
  getProviders(): Promise<OfficialProviderStatus[]>;
}

export interface OfficialStatusServiceOptions {
  fetchImpl?: FetchLike;
  now?: () => Date;
  cacheTtlMs?: number;
  providers?: ProviderConfig[];
}

const DEFAULT_CACHE_TTL_MS = 60_000;
const RECENT_INCIDENT_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const OFFICIAL_UPTIME_UNAVAILABLE = "官方未公开";

const DEFAULT_PROVIDERS: ProviderConfig[] = [
  {
    provider: "OpenAI",
    url: "https://status.openai.com/api/v2/summary.json",
    incidentsUrl: "https://status.openai.com/api/v2/incidents.json",
    uptimeUrl: "https://status.openai.com/",
    componentAllowList: ["Codex API", "Responses API", "Realtime", "Embeddings", "Fine-tuning", "Batch", "Files", "Moderations", "Images", "Audio"],
    eventKeywords: ["api", "responses", "codex", "gpt", "model", "realtime", "embedding", "moderation", "image", "audio"],
    uptimeLabels: ["APIs"],
    baselineLatencyMs: 187,
    fallbackComponents: ["Codex API", "Responses API", "Realtime", "Embeddings"]
  },
  {
    provider: "Claude",
    url: "https://status.claude.com/api/v2/summary.json",
    incidentsUrl: "https://status.claude.com/api/v2/incidents.json",
    componentAllowList: ["Claude API (api.anthropic.com)", "Claude Console (platform.claude.com)", "Claude Code", "claude.ai"],
    eventKeywords: ["api", "claude", "model", "opus", "sonnet", "haiku", "code", "structured outputs", "latency", "error"],
    baselineLatencyMs: 231,
    fallbackComponents: ["Claude API (api.anthropic.com)", "Claude Console (platform.claude.com)", "Claude Code", "claude.ai"]
  },
  {
    provider: "Gemini",
    url: "https://status.cloud.google.com/incidents.json",
    baselineLatencyMs: 268,
    fallbackComponents: ["Generate Content", "Streaming", "JSON Mode", "Embeddings"]
  }
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeStatuspageIndicator(indicator: string | null): OfficialState {
  if (indicator === "major" || indicator === "critical") {
    return "incident";
  }
  if (indicator === "minor") {
    return "degraded";
  }
  return "normal";
}

function normalizeComponentStatus(status: string | null): ComponentState {
  if (status === "major_outage" || status === "partial_outage") {
    return "incident";
  }
  if (status === "degraded_performance" || status === "under_maintenance") {
    return "degraded";
  }
  return "normal";
}

function normalizeIncidentStatus(status: string | null): EventState {
  if (status === "resolved" || status === "completed") {
    return "resolved";
  }
  if (status === "monitoring" || status === "postmortem") {
    return "monitoring";
  }
  return "investigating";
}

function dayFromIso(value: string | null, fallback: Date): string {
  if (!value) {
    return fallback.toISOString().slice(0, 10);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback.toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
}

function incidentUpdatedAt(incident: Record<string, unknown>): string | null {
  return asString(incident.updated_at) ?? asString(incident.resolved_at) ?? asString(incident.published_at) ?? asString(incident.created_at) ?? asString(incident.started_at);
}

function timestampFromIso(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function latestIso(values: Array<string | null | undefined>): string | null {
  const latest = values.reduce<{ timestamp: number; value: string } | null>((current, value) => {
    const timestamp = timestampFromIso(value ?? null);
    if (timestamp === null) {
      return current;
    }
    if (!current || timestamp > current.timestamp) {
      return {
        timestamp,
        value: value as string
      };
    }
    return current;
  }, null);
  return latest?.value ?? null;
}

function isRecentIso(value: string | null, now: Date, days = RECENT_INCIDENT_DAYS): boolean {
  const timestamp = timestampFromIso(value);
  if (timestamp === null) {
    return false;
  }
  return timestamp >= now.getTime() - days * MS_PER_DAY;
}

function hasRecentTimestamp(values: Array<string | null>, now: Date): boolean {
  return values.some((value) => isRecentIso(value, now));
}

function incidentTimeline(incident: Record<string, unknown>): Array<string | null> {
  return [
    asString(incident.created_at),
    asString(incident.published_at),
    asString(incident.started_at),
    asString(incident.begin),
    asString(incident.updated_at),
    asString(incident.resolved_at),
    asString(incident.end)
  ];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeHtmlText(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\\u0026/g, "&");
}

function textMatchesKeywords(text: string, keywords: string[] | undefined): boolean {
  if (!keywords || keywords.length === 0) {
    return true;
  }
  const normalized = text.toLowerCase();
  return keywords.some((keyword) => normalized.includes(keyword.toLowerCase()));
}

function componentMatchesConfig(config: ProviderConfig, name: string): boolean {
  if (!config.componentAllowList || config.componentAllowList.length === 0) {
    return true;
  }
  const normalized = name.toLowerCase();
  return config.componentAllowList.some((allowed) => normalized === allowed.toLowerCase() || normalized.includes(allowed.toLowerCase()));
}

function incidentMatchesConfig(config: ProviderConfig, incident: Record<string, unknown>): boolean {
  const text = [
    asString(incident.name),
    asString(incident.impact),
    asString(incident.status),
    asString(incident.body),
    asString(incident.message),
    asString(incident.message_string)
  ].filter(Boolean).join(" ");
  return textMatchesKeywords(text, config.eventKeywords);
}

function stateRank(state: OfficialState): number {
  if (state === "incident") {
    return 2;
  }
  if (state === "degraded") {
    return 1;
  }
  return 0;
}

function worstState(states: OfficialState[]): OfficialState {
  return states.reduce<OfficialState>((worst, state) => (stateRank(state) > stateRank(worst) ? state : worst), "normal");
}

function stateFromComponents(components: Array<{ status: ComponentState }>): OfficialState {
  return worstState(components.map((component) => component.status));
}

function extractUptimeSummary(html: string | null, labels: string[] | undefined): string | null {
  if (!html || !labels || labels.length === 0) {
    return null;
  }

  const decoded = decodeHtmlText(html);
  const entries = labels
    .map((label) => {
      const pattern = new RegExp(`${escapeRegExp(label)}[\\s\\S]{0,4000}?<var percentage>([0-9.]+)<\\/var>% uptime`, "i");
      const match = decoded.match(pattern);
      return match?.[1] ? `${label} ${match[1]}%` : null;
    })
    .filter((entry): entry is string => Boolean(entry));
  return entries.length > 0 ? entries.join(" / ") : null;
}

function sortByLatestTimestamp<T extends Record<string, unknown>>(records: T[]): T[] {
  return [...records].sort((left, right) => {
    const leftTimestamp = timestampFromIso(latestIso(incidentTimeline(left))) ?? 0;
    const rightTimestamp = timestampFromIso(latestIso(incidentTimeline(right))) ?? 0;
    return rightTimestamp - leftTimestamp;
  });
}

function dedupeIncidents(incidents: Record<string, unknown>[]): Record<string, unknown>[] {
  const seen = new Set<string>();
  return incidents.filter((incident, index) => {
    const identityParts = [asString(incident.name), asString(incident.created_at), asString(incident.begin)].filter(Boolean);
    const key = asString(incident.id) ?? (identityParts.length > 0 ? identityParts.join("|") : `incident-${index}`);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function statuspageSummaryPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return isRecord(payload.summary) ? payload.summary : payload;
}

function statuspageIncidentPayloads(payload: Record<string, unknown>, summary: Record<string, unknown>): Record<string, unknown>[] {
  const fromSummary = Array.isArray(summary.incidents) ? summary.incidents.filter(isRecord) : [];
  const fromHistory = isRecord(payload.incidents) && Array.isArray(payload.incidents.incidents)
    ? payload.incidents.incidents.filter(isRecord)
    : Array.isArray(payload.incidents)
      ? payload.incidents.filter(isRecord)
      : [];
  return dedupeIncidents([...fromSummary, ...fromHistory]);
}

function statuspageIncidentState(incidents: Record<string, unknown>[]): OfficialState {
  const activeIncidents = incidents.filter((incident) => normalizeIncidentStatus(asString(incident.status)) !== "resolved");
  if (activeIncidents.some((incident) => {
    const impact = asString(incident.impact);
    return impact === "major" || impact === "critical";
  })) {
    return "incident";
  }
  return activeIncidents.length > 0 ? "degraded" : "normal";
}

function googleIncidentEndedAt(incident: Record<string, unknown>): string | null {
  return asString(incident.end) ?? asString(incident.resolved_at) ?? asString(incident.resolved);
}

function isGoogleIncidentActive(incident: Record<string, unknown>, now: Date): boolean {
  const endedAt = timestampFromIso(googleIncidentEndedAt(incident));
  if (endedAt !== null && endedAt <= now.getTime()) {
    return false;
  }

  const statusText = [asString(incident.status), asString(incident.status_impact)].filter(Boolean).join(" ").toLowerCase();
  return !/resolved|closed|completed/.test(statusText);
}

function googleIncidentEventStatus(incident: Record<string, unknown>, now: Date): EventState {
  return isGoogleIncidentActive(incident, now) ? normalizeIncidentStatus(asString(incident.status)) : "resolved";
}

function googleIncidentState(incidents: Record<string, unknown>[], now: Date): OfficialState {
  const activeIncidents = incidents.filter((incident) => isGoogleIncidentActive(incident, now));
  if (activeIncidents.some((incident) => {
    const impact = asString(incident.status_impact);
    const severity = asString(incident.severity);
    return impact === "SERVICE_OUTAGE" || severity === "high";
  })) {
    return "incident";
  }
  return activeIncidents.length > 0 ? "degraded" : "normal";
}

function fallbackStatus(config: ProviderConfig, now: Date): OfficialProviderStatus {
  const updatedAt = now.toISOString();
  return {
    provider: config.provider,
    state: "normal",
    uptime30d: "官方状态暂不可用",
    baselineLatencyMs: config.baselineLatencyMs,
    incidents30d: 0,
    updatedAt,
    components: config.fallbackComponents.map((name) => ({
      name,
      status: "normal"
    })),
    events: [
      {
        date: updatedAt.slice(0, 10),
        title: "官方状态暂不可用，使用本地缓存占位",
        status: "monitoring"
      }
    ]
  };
}

function parseStatuspagePayload(config: ProviderConfig, payload: unknown, now: Date): OfficialProviderStatus | null {
  if (!isRecord(payload)) {
    return null;
  }

  const summary = statuspageSummaryPayload(payload);
  const status = isRecord(summary.status) ? summary.status : {};
  const state = normalizeStatuspageIndicator(asString(status.indicator));
  const componentsPayload = Array.isArray(summary.components) ? summary.components : [];
  const components = componentsPayload
    .filter(isRecord)
    .filter((component) => componentMatchesConfig(config, asString(component.name) ?? ""))
    .map((component) => ({
      name: asString(component.name) ?? "Unknown Component",
      status: normalizeComponentStatus(asString(component.status))
    }))
    .slice(0, 8);

  const incidentsPayload = statuspageIncidentPayloads(payload, summary).filter((incident) => incidentMatchesConfig(config, incident));
  const recentIncidents = sortByLatestTimestamp(incidentsPayload.filter((incident) => hasRecentTimestamp(incidentTimeline(incident), now))).slice(0, 8);
  const events = recentIncidents.slice(0, 4).map((incident) => ({
    date: dayFromIso(incidentUpdatedAt(incident), now),
    title: asString(incident.name) ?? "官方事件",
    status: normalizeIncidentStatus(asString(incident.status))
  }));

  const summaryPage = isRecord(summary.page) ? summary.page : {};
  const incidentsPage = isRecord(payload.incidents) && isRecord(payload.incidents.page) ? payload.incidents.page : {};
  const updatedAt =
    latestIso([
      asString(summaryPage.updated_at),
      asString(incidentsPage.updated_at),
      ...componentsPayload.filter(isRecord).map((component) => asString(component.updated_at)),
      ...recentIncidents.flatMap(incidentTimeline)
    ]) ?? now.toISOString();
  const derivedIncidentState = statuspageIncidentState(recentIncidents);
  const componentState = stateFromComponents(components);
  const derivedState = config.componentAllowList || config.eventKeywords
    ? worstState([componentState, derivedIncidentState])
    : state === "normal"
      ? derivedIncidentState
      : state;
  const uptime30d = extractUptimeSummary(asString(payload.uptimeHtml), config.uptimeLabels) ?? OFFICIAL_UPTIME_UNAVAILABLE;

  return {
    provider: config.provider,
    state: derivedState,
    uptime30d,
    baselineLatencyMs: config.baselineLatencyMs,
    incidents30d: recentIncidents.length,
    updatedAt,
    components: components.length > 0 ? components : fallbackStatus(config, now).components,
    events: events.length > 0
      ? events
      : [
          {
            date: now.toISOString().slice(0, 10),
            title: "当前无公开故障",
            status: "resolved"
          }
        ]
  };
}

function parseGoogleStatusPayload(config: ProviderConfig, payload: unknown, now: Date): OfficialProviderStatus | null {
  const incidents = Array.isArray(payload) ? payload.filter(isRecord) : isRecord(payload) && Array.isArray(payload.incidents) ? payload.incidents.filter(isRecord) : [];
  const aiIncidents = incidents
    .filter((incident) => {
      const text = JSON.stringify(incident).toLowerCase();
      return text.includes("gemini") || text.includes("vertex ai") || text.includes("generative ai") || text.includes("ai platform");
    })
    .filter((incident) => hasRecentTimestamp(incidentTimeline(incident), now))
    .sort((left, right) => {
      const leftTimestamp = timestampFromIso(latestIso(incidentTimeline(left))) ?? 0;
      const rightTimestamp = timestampFromIso(latestIso(incidentTimeline(right))) ?? 0;
      return rightTimestamp - leftTimestamp;
    })
    .slice(0, 8);

  const state = googleIncidentState(aiIncidents, now);
  const events = aiIncidents.slice(0, 4).map((incident) => ({
    date: dayFromIso(asString(incident.begin) ?? asString(incident.created), now),
    title: asString(incident.external_desc) ?? asString(incident.name) ?? "Google Cloud AI 事件",
    status: googleIncidentEventStatus(incident, now)
  }));
  const updatedAt = latestIso(aiIncidents.flatMap(incidentTimeline)) ?? now.toISOString();

  return {
    provider: config.provider,
    state,
    uptime30d: OFFICIAL_UPTIME_UNAVAILABLE,
    baselineLatencyMs: config.baselineLatencyMs,
    incidents30d: aiIncidents.length,
    updatedAt,
    components: config.fallbackComponents.map((name) => ({
      name,
      status: state === "normal" ? "normal" : state
    })),
    events: events.length > 0
      ? events
      : [
          {
            date: now.toISOString().slice(0, 10),
            title: "当前无公开故障",
            status: "resolved"
          }
        ]
  };
}

export function parseOfficialStatusPayload(config: ProviderConfig, payload: unknown, now = new Date()): OfficialProviderStatus | null {
  if (config.provider === "Gemini") {
    return parseGoogleStatusPayload(config, payload, now);
  }
  return parseStatuspagePayload(config, payload, now);
}

export function fallbackOfficialStatuses(now = new Date(), providers = DEFAULT_PROVIDERS): OfficialProviderStatus[] {
  return providers.map((provider) => fallbackStatus(provider, now));
}

export class OfficialStatusService implements OfficialStatusProvider {
  private readonly fetchImpl: FetchLike;
  private readonly now: () => Date;
  private readonly cacheTtlMs: number;
  private readonly providers: ProviderConfig[];
  private cached: { expiresAtMs: number; providers: OfficialProviderStatus[] } | null = null;

  constructor(options: OfficialStatusServiceOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.providers = options.providers ?? DEFAULT_PROVIDERS;
  }

  async getProviders(): Promise<OfficialProviderStatus[]> {
    const now = this.now();
    if (this.cached && now.getTime() < this.cached.expiresAtMs) {
      return this.cached.providers;
    }

    const providers = await Promise.all(this.providers.map((provider) => this.fetchProvider(provider, now)));
    this.cached = {
      expiresAtMs: now.getTime() + this.cacheTtlMs,
      providers
    };
    return providers;
  }

  private async fetchProvider(config: ProviderConfig, now: Date): Promise<OfficialProviderStatus> {
    try {
      const response = await this.fetchImpl(config.url, {
        headers: {
          accept: "application/json"
        }
      });
      if (!response.ok) {
        return fallbackStatus(config, now);
      }
      const payload = await response.json();
      const incidentsPayload = config.incidentsUrl ? await this.fetchIncidents(config.incidentsUrl) : undefined;
      const uptimeHtml = config.uptimeUrl ? await this.fetchText(config.uptimeUrl) : undefined;
      const combinedPayload =
        incidentsPayload === undefined && uptimeHtml === undefined
          ? payload
          : { summary: payload, incidents: incidentsPayload, uptimeHtml };
      return parseOfficialStatusPayload(config, combinedPayload, now) ?? fallbackStatus(config, now);
    } catch {
      return fallbackStatus(config, now);
    }
  }

  private async fetchIncidents(url: string): Promise<unknown | undefined> {
    try {
      const response = await this.fetchImpl(url, {
        headers: {
          accept: "application/json"
        }
      });
      return response.ok ? await response.json() : undefined;
    } catch {
      return undefined;
    }
  }

  private async fetchText(url: string): Promise<string | undefined> {
    try {
      const response = await this.fetchImpl(url, {
        headers: {
          accept: "text/html"
        }
      });
      return response.ok ? await response.text() : undefined;
    } catch {
      return undefined;
    }
  }
}

export const defaultOfficialStatusService = new OfficialStatusService();
