import { createServer } from "node:http";

export interface MockRelayOptions {
  requireV1?: boolean;
  failModels?: boolean;
  authFail?: boolean;
  supportResponses?: boolean;
  toolCalls?: boolean;
  modelPayloadShape?: "data" | "models" | "bare";
  omitStreamingData?: boolean;
  anthropicOnly?: boolean;
}

export async function startMockRelay(options: MockRelayOptions = {}): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = createServer(async (request, response) => {
    const url = request.url ?? "/";
    const auth = request.headers.authorization;

    if (options.authFail || auth !== "Bearer test-key") {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "unauthorized" } }));
      return;
    }

    if (options.requireV1 && !url.startsWith("/v1/")) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "missing v1" } }));
      return;
    }

    const normalizedUrl = url.replace(/^\/v1/, "");

    if (request.method === "GET" && normalizedUrl === "/models") {
      if (options.failModels) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "not found" } }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      const models = options.anthropicOnly
        ? [{ id: "claude-3-5-sonnet-latest" }, { id: "claude-3-haiku" }]
        : [{ id: "gpt-4.1" }, { id: "claude-sonnet-claimed" }, { id: "premium-model" }];
      if (options.modelPayloadShape === "models") {
        response.end(JSON.stringify({ models }));
        return;
      }
      if (options.modelPayloadShape === "bare") {
        response.end(JSON.stringify(models));
        return;
      }
      response.end(JSON.stringify({ data: models }));
      return;
    }

    if (request.method === "POST" && normalizedUrl === "/responses") {
      if (options.anthropicOnly) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "responses unavailable" } }));
        return;
      }
      if (!options.supportResponses) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "responses unavailable" } }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ output_text: "OK" }));
      return;
    }

    if (request.method === "POST" && normalizedUrl === "/chat/completions") {
      if (options.anthropicOnly) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "chat completions unavailable" } }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));

      if (body.stream) {
        response.writeHead(200, {
          "content-type": "text/event-stream"
        });
        if (!options.omitStreamingData) {
          response.write('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n');
        }
        response.write('data: {"usage":{"total_tokens":12}}\n\n');
        response.write("data: [DONE]\n\n");
        response.end();
        return;
      }

      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      const lastMessage = Array.isArray(body.messages) ? String(body.messages.at(-1)?.content ?? "") : "";
      let content = body.response_format?.type === "json_schema" ? "{\"status\":\"ok\",\"count\":1}" : "{\"ok\":true}";
      if (lastMessage.includes("隐藏标记")) {
        content = "relay-check-needle-4937";
      } else if (lastMessage.includes("add(a: number")) {
        content = "function add(a: number, b: number): number { return a + b; }";
      } else if (lastMessage.includes("Deep round")) {
        content = "stable";
      } else if (lastMessage.includes("三步计划")) {
        content = "{\"steps\":[\"read failure\",\"inspect code\",\"run tests\"]}";
      } else if (lastMessage.includes("Cannot find module")) {
        content = "安装缺失的 tsx 依赖后重新运行。";
      } else if (lastMessage.includes("unified diff")) {
        content = "--- a/file.ts\n+++ b/file.ts\n@@\n-return a - b;\n+return a + b;";
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content,
                ...(hasTools && options.toolCalls
                  ? {
                      tool_calls: [
                        {
                          id: "tool_1",
                          type: "function",
                          function: {
                            name: "get_weather",
                            arguments: "{\"city\":\"Shanghai\"}"
                          }
                        }
                      ]
                    }
                  : {})
              }
            }
          ],
          usage: {
            prompt_tokens: 11,
            completion_tokens: 7,
            total_tokens: 18
          }
        })
      );
      return;
    }

    if (request.method === "POST" && normalizedUrl === "/messages") {
      if (!options.anthropicOnly) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "messages unavailable" } }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (body.stream) {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write("event: message_start\n");
        response.write('data: {"type":"message_start","message":{"id":"msg_1","type":"message"}}\n\n');
        response.write("event: content_block_delta\n");
        response.write('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\n');
        response.write("event: message_stop\n");
        response.write('data: {"type":"message_stop"}\n\n');
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          type: "message",
          content: [{ type: "text", text: "OK" }],
          usage: { input_tokens: 4, output_tokens: 1 }
        })
      );
      return;
    }

    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: "unknown path" } }));
  });

  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("failed to bind mock relay"));
        return;
      }
      resolve(address.port);
    });
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      })
  };
}
