export interface ModelToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type ModelMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ModelToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ModelTurn {
  content: string;
  toolCalls: ModelToolCall[];
}

export interface ModelClient {
  embed(input: string[]): Promise<number[][]>;
  complete(messages: ModelMessage[], tools: ToolSpec[]): Promise<ModelTurn>;
}

export function openAiClient(key: string): ModelClient {
  const chatModel = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const embeddingModel = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
  return {
    async embed(input) {
      const response = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model: embeddingModel, input }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error(`Embeddings request failed (${response.status}).`);
      const body = (await response.json()) as { data?: { embedding?: number[]; index?: number }[] };
      const rows = [...(body.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      if (rows.length !== input.length || rows.some((row) => !row.embedding?.length)) {
        throw new Error("Embeddings response did not cover the input.");
      }
      return rows.map((row) => row.embedding ?? []);
    },
    async complete(messages, tools) {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: chatModel,
          temperature: 0.2,
          messages: messages.map(toApiMessage),
          tools: tools.map((tool) => ({ type: "function", function: tool })),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error(`Chat request failed (${response.status}).`);
      const body = (await response.json()) as {
        choices?: {
          message?: {
            content?: string | null;
            tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
          };
        }[];
      };
      const message = body.choices?.[0]?.message;
      const toolCalls = (message?.tool_calls ?? [])
        .map((call) => ({
          id: call.id ?? "",
          name: call.function?.name ?? "",
          arguments: call.function?.arguments ?? "{}",
        }))
        .filter((call) => call.id && call.name);
      return { content: message?.content?.trim() ?? "", toolCalls };
    },
  };
}

function toApiMessage(message: ModelMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  }
  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      })),
    };
  }
  return { role: message.role, content: message.content };
}
