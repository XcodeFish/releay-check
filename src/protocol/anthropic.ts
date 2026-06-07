import { clipText } from "../core/utils.js";
import type { HttpJsonResponse } from "./openai.js";

export interface AnthropicClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export interface AnthropicMessageResponse {
  type?: string;
  content?: Array<{
    type?: string;
    text?: string;
  }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

export class AnthropicCompatibleClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AnthropicClientOptions) {
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listModels(): Promise<HttpJsonResponse<unknown>> {
    return this.requestJson<unknown>("/models", {
      method: "GET"
    });
  }

  async createMessage(model: string): Promise<HttpJsonResponse<AnthropicMessageResponse>> {
    return this.requestJson<AnthropicMessageResponse>("/messages", {
      method: "POST",
      body: JSON.stringify({
        model,
        max_tokens: 8,
        messages: [{ role: "user", content: "Reply OK" }]
      })
    });
  }

  async createStreamingMessage(model: string): Promise<{
    ok: boolean;
    status: number;
    events: string[];
    text: string;
  }> {
    const response = await this.fetchImpl(`${this.baseUrl}/messages`, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({
        model,
        max_tokens: 8,
        stream: true,
        messages: [{ role: "user", content: "Reply OK" }]
      })
    });

    if (!response.body) {
      return {
        ok: response.ok,
        status: response.status,
        events: [],
        text: clipText(await response.text())
      };
    }

    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    let buffer = "";
    let rawText = "";
    const events: string[] = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      const decoded = decoder.decode(value, { stream: true });
      rawText += decoded;
      buffer += decoded;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("event:")) {
          events.push(trimmed.slice(6).trim());
        }
      }
    }

    if (buffer.trim()) {
      rawText += buffer;
      const trimmed = buffer.trim();
      if (trimmed.startsWith("event:")) {
        events.push(trimmed.slice(6).trim());
      }
    }

    return {
      ok: response.ok,
      status: response.status,
      events,
      text: clipText(events.length > 0 ? events.join(" ") : rawText.trim())
    };
  }

  private buildHeaders(): HeadersInit {
    return {
      "content-type": "application/json",
      "x-api-key": this.apiKey,
      authorization: `Bearer ${this.apiKey}`,
      "anthropic-version": "2023-06-01"
    };
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<HttpJsonResponse<T>> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...this.buildHeaders(),
        ...(init.headers ?? {})
      }
    });

    const text = await response.text();

    try {
      return {
        ok: response.ok,
        status: response.status,
        data: text ? (JSON.parse(text) as T) : undefined,
        text: clipText(text)
      };
    } catch {
      return {
        ok: response.ok,
        status: response.status,
        text: clipText(text)
      };
    }
  }
}
