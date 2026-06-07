import { clipText } from "../core/utils.js";

export interface HttpJsonResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  text?: string;
}

export interface OpenAIClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatCompletionOptions {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  responseFormat?: Record<string, unknown>;
  tools?: Array<Record<string, unknown>>;
  toolChoice?: "auto" | "required" | Record<string, unknown>;
}

export interface OpenAIChatChoice {
  message?: {
    content?: string | null;
    tool_calls?: Array<{
      id?: string;
      type?: string;
      function?: {
        name?: string;
        arguments?: string;
      };
    }>;
  };
}

export interface OpenAIChatResponse {
  choices?: OpenAIChatChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export class OpenAICompatibleClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAIClientOptions) {
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listModels(): Promise<HttpJsonResponse<unknown>> {
    return this.requestJson<unknown>("/models", {
      method: "GET"
    });
  }

  async probeResponsesApi(): Promise<HttpJsonResponse<unknown>> {
    return this.requestJson<unknown>("/responses", {
      method: "POST",
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        input: "Say OK"
      })
    });
  }

  async createChatCompletion(options: ChatCompletionOptions): Promise<HttpJsonResponse<OpenAIChatResponse>> {
    return this.requestJson<OpenAIChatResponse>("/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model: options.model,
        messages: options.messages,
        stream: false,
        response_format: options.responseFormat,
        tools: options.tools,
        tool_choice: options.toolChoice
      })
    });
  }

  async createStreamingChatCompletion(options: ChatCompletionOptions): Promise<{
    ok: boolean;
    status: number;
    chunks: string[];
    usageReturned: boolean;
    text: string;
  }> {
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({
        model: options.model,
        messages: options.messages,
        stream: true
      })
    });

    if (!response.body) {
      return {
        ok: response.ok,
        status: response.status,
        chunks: [],
        usageReturned: false,
        text: clipText(await response.text())
      };
    }

    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    let buffer = "";
    let rawText = "";
    const chunks: string[] = [];
    let usageReturned = false;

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
        if (!trimmed.startsWith("data:")) {
          continue;
        }
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") {
          continue;
        }
        chunks.push(payload);
        if (payload.includes("\"usage\"")) {
          usageReturned = true;
        }
      }
    }

    if (buffer.trim()) {
      rawText += buffer;
      const trimmed = buffer.trim();
      if (trimmed.startsWith("data:")) {
        const payload = trimmed.slice(5).trim();
        if (payload && payload !== "[DONE]") {
          chunks.push(payload);
          if (payload.includes("\"usage\"")) {
            usageReturned = true;
          }
        }
      }
    }

    return {
      ok: response.ok,
      status: response.status,
      chunks,
      usageReturned,
      text: clipText(chunks.length > 0 ? chunks.join(" ") : rawText.trim())
    };
  }

  private buildHeaders(): HeadersInit {
    return {
      "content-type": "application/json",
      authorization: `Bearer ${this.apiKey}`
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
