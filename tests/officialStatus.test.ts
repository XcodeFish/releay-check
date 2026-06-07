import { describe, expect, it } from "vitest";

import {
  fallbackOfficialStatuses,
  OfficialStatusService,
  parseOfficialStatusPayload,
  type ProviderConfig
} from "../src/core/officialStatus.js";

const openaiConfig: ProviderConfig = {
  provider: "OpenAI",
  url: "https://status.openai.com/api/v2/summary.json",
  baselineLatencyMs: 187,
  fallbackComponents: ["Chat Completions", "Responses API"]
};

const openaiApiConfig: ProviderConfig = {
  ...openaiConfig,
  componentAllowList: ["Responses API", "Codex API"],
  eventKeywords: ["api", "codex", "gpt", "model", "responses"],
  uptimeLabels: ["APIs"]
};

describe("official status service", () => {
  it("parses statuspage summary payloads", () => {
    const parsed = parseOfficialStatusPayload(
      openaiConfig,
      {
        status: {
          indicator: "minor"
        },
        page: {
          updated_at: "2026-06-06T08:30:00.000Z"
        },
        components: [
          { name: "Chat Completions", status: "operational", updated_at: "2026-06-06T08:00:00.000Z" },
          { name: "Responses API", status: "degraded_performance", updated_at: "2026-06-06T08:01:00.000Z" },
          { name: "Streaming", status: "partial_outage", updated_at: "2026-06-06T08:02:00.000Z" }
        ],
        incidents: [
          {
            name: "部分区域延迟升高",
            status: "monitoring",
            updated_at: "2026-06-06T07:00:00.000Z"
          }
        ]
      },
      new Date("2026-06-06T09:00:00.000Z")
    );

    expect(parsed?.provider).toBe("OpenAI");
    expect(parsed?.state).toBe("degraded");
    expect(parsed?.uptime30d).toBe("官方未公开");
    expect(parsed?.updatedAt).toBe("2026-06-06T08:30:00.000Z");
    expect(parsed?.components).toEqual([
      { name: "Chat Completions", status: "normal" },
      { name: "Responses API", status: "degraded" },
      { name: "Streaming", status: "incident" }
    ]);
    expect(parsed?.events[0]).toEqual({
      date: "2026-06-06",
      title: "部分区域延迟升高",
      status: "monitoring"
    });
  });

  it("combines statuspage summary and historical incidents for 30 day counts", () => {
    const parsed = parseOfficialStatusPayload(
      openaiConfig,
      {
        summary: {
          page: {
            updated_at: "2026-06-06T08:30:00.000Z"
          },
          status: {
            indicator: "none"
          },
          components: [{ name: "Chat Completions", status: "operational" }]
        },
        incidents: {
          page: {
            updated_at: "2026-06-06T10:00:00.000Z"
          },
          incidents: [
            {
              id: "recent-a",
              name: "登录异常",
              status: "resolved",
              created_at: "2026-06-05T10:00:00.000Z",
              updated_at: "2026-06-05T11:00:00.000Z"
            },
            {
              id: "recent-b",
              name: "部分模型延迟升高",
              status: "resolved",
              created_at: "2026-05-20T10:00:00.000Z",
              updated_at: "2026-05-20T11:00:00.000Z"
            },
            {
              id: "old",
              name: "旧事件",
              status: "resolved",
              created_at: "2026-04-01T10:00:00.000Z",
              updated_at: "2026-04-01T11:00:00.000Z"
            }
          ]
        }
      },
      new Date("2026-06-06T12:00:00.000Z")
    );

    expect(parsed?.state).toBe("normal");
    expect(parsed?.incidents30d).toBe(2);
    expect(parsed?.updatedAt).toBe("2026-06-06T10:00:00.000Z");
    expect(parsed?.events.map((event) => event.title)).toEqual(["登录异常", "部分模型延迟升高"]);
  });

  it("filters OpenAI official data to API-relevant components and incidents", () => {
    const parsed = parseOfficialStatusPayload(
      openaiApiConfig,
      {
        summary: {
          page: {
            updated_at: "2026-06-06T08:30:00.000Z"
          },
          status: {
            indicator: "none"
          },
          components: [
            { name: "Login", status: "partial_outage", updated_at: "2026-06-06T08:00:00.000Z" },
            { name: "Responses API", status: "operational", updated_at: "2026-06-06T08:01:00.000Z" },
            { name: "Codex API", status: "degraded_performance", updated_at: "2026-06-06T08:02:00.000Z" }
          ]
        },
        incidents: {
          incidents: [
            {
              id: "login",
              name: "Users unable to sign in",
              status: "resolved",
              created_at: "2026-06-05T10:00:00.000Z",
              updated_at: "2026-06-05T11:00:00.000Z"
            },
            {
              id: "api",
              name: "Elevated error rates for Responses API",
              status: "resolved",
              created_at: "2026-06-04T10:00:00.000Z",
              updated_at: "2026-06-04T11:00:00.000Z"
            }
          ]
        },
        uptimeHtml: "<h3>APIs</h3><span><var percentage>99.98</var>% uptime</span>"
      },
      new Date("2026-06-06T12:00:00.000Z")
    );

    expect(parsed?.state).toBe("degraded");
    expect(parsed?.uptime30d).toBe("APIs 99.98%");
    expect(parsed?.components).toEqual([
      { name: "Responses API", status: "normal" },
      { name: "Codex API", status: "degraded" }
    ]);
    expect(parsed?.events.map((event) => event.title)).toEqual(["Elevated error rates for Responses API"]);
  });

  it("fetches statuspage incident history when a provider exposes it", async () => {
    const urls: string[] = [];
    const service = new OfficialStatusService({
      now: () => new Date("2026-06-06T12:00:00.000Z"),
      providers: [
        {
          ...openaiConfig,
          incidentsUrl: "https://status.openai.com/api/v2/incidents.json",
          uptimeUrl: "https://status.openai.com/",
          uptimeLabels: ["APIs"]
        }
      ],
      fetchImpl: async (input) => {
        urls.push(String(input));
        if (String(input) === "https://status.openai.com/") {
          return new Response("<h3>APIs</h3><span><var percentage>99.98</var>% uptime</span>", {
            status: 200,
            headers: { "content-type": "text/html" }
          });
        }
        const body = String(input).endsWith("/incidents.json")
          ? {
              incidents: [
                {
                  name: "近期事件",
                  status: "resolved",
                  created_at: "2026-06-05T10:00:00.000Z",
                  updated_at: "2026-06-05T11:00:00.000Z"
                }
              ]
            }
          : {
              status: { indicator: "none" },
              components: [{ name: "Chat Completions", status: "operational" }]
            };
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });

    const providers = await service.getProviders();
    expect(urls).toEqual([
      "https://status.openai.com/api/v2/summary.json",
      "https://status.openai.com/api/v2/incidents.json",
      "https://status.openai.com/"
    ]);
    expect(providers[0].incidents30d).toBe(1);
    expect(providers[0].uptime30d).toBe("APIs 99.98%");
    expect(providers[0].events[0].title).toBe("近期事件");
  });

  it("uses a 60s-style cache instead of refetching within ttl", async () => {
    let callCount = 0;
    let currentMs = Date.parse("2026-06-06T09:00:00.000Z");
    const service = new OfficialStatusService({
      now: () => new Date(currentMs),
      cacheTtlMs: 60_000,
      providers: [openaiConfig],
      fetchImpl: async () => {
        callCount += 1;
        return new Response(
          JSON.stringify({
            status: { indicator: "none" },
            components: [{ name: "Chat Completions", status: "operational" }],
            incidents: []
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" }
          }
        );
      }
    });

    await expect(service.getProviders()).resolves.toHaveLength(1);
    currentMs += 30_000;
    await expect(service.getProviders()).resolves.toHaveLength(1);
    expect(callCount).toBe(1);

    currentMs += 31_000;
    await expect(service.getProviders()).resolves.toHaveLength(1);
    expect(callCount).toBe(2);
  });

  it("falls back to safe local status when fetch fails", async () => {
    const service = new OfficialStatusService({
      now: () => new Date("2026-06-06T09:00:00.000Z"),
      providers: [openaiConfig],
      fetchImpl: async () => {
        throw new Error("network down");
      }
    });

    const providers = await service.getProviders();
    expect(providers).toHaveLength(1);
    expect(providers[0]).toEqual(fallbackOfficialStatuses(new Date("2026-06-06T09:00:00.000Z"), [openaiConfig])[0]);
  });

  it("parses Google incident payloads for Gemini status", () => {
    const config: ProviderConfig = {
      provider: "Gemini",
      url: "https://status.cloud.google.com/incidents.json",
      baselineLatencyMs: 268,
      fallbackComponents: ["Generate Content", "Streaming"]
    };

    const parsed = parseOfficialStatusPayload(
      config,
      [
        {
          external_desc: "Vertex AI Gemini API elevated errors",
          status: "investigating",
          status_impact: "SERVICE_OUTAGE",
          severity: "high",
          begin: "2026-06-06T06:00:00.000Z"
        }
      ],
      new Date("2026-06-06T09:00:00.000Z")
    );

    expect(parsed?.provider).toBe("Gemini");
    expect(parsed?.state).toBe("incident");
    expect(parsed?.components.every((component) => component.status === "incident")).toBe(true);
    expect(parsed?.events[0]?.status).toBe("investigating");
  });

  it("ignores old ended Google AI incidents for current Gemini status", () => {
    const config: ProviderConfig = {
      provider: "Gemini",
      url: "https://status.cloud.google.com/incidents.json",
      baselineLatencyMs: 268,
      fallbackComponents: ["Generate Content", "Streaming"]
    };

    const parsed = parseOfficialStatusPayload(
      config,
      [
        {
          external_desc: "Vertex AI Gemini API customers experienced increased error rates",
          status_impact: "SERVICE_DISRUPTION",
          severity: "medium",
          begin: "2026-02-27T12:37:00.000Z",
          end: "2026-02-27T14:35:00.000Z"
        }
      ],
      new Date("2026-06-06T09:00:00.000Z")
    );

    expect(parsed?.state).toBe("normal");
    expect(parsed?.incidents30d).toBe(0);
    expect(parsed?.components.every((component) => component.status === "normal")).toBe(true);
    expect(parsed?.events[0]?.title).toBe("当前无公开故障");
  });
});
