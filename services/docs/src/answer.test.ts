import { signToken } from "@lumen/auth";
import { MemoryStore } from "@lumen/domain/server";
import { close, listen } from "@lumen/http";
import type http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createActionsServer } from "../../actions/src/server.js";
import { createSearchServer } from "../../search/src/server.js";
import { answerQuestion } from "./answer.js";
import { loadPolicyIndex } from "./corpus.js";
import type { ModelClient } from "./model.js";
import { createDocsServer } from "./server.js";

const secret = "test-secret";
const token = signToken(
  { id: "staff-mira", username: "mira", name: "Mira Ellison", role: "front_desk" },
  secret,
);

let servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.map((server) => close(server)));
  servers = [];
  delete process.env.OPENAI_API_KEY;
});

describe("docs retrieval and tools", () => {
  it("answers a policy question from the local index when no model is configured", async () => {
    delete process.env.OPENAI_API_KEY;
    const answer = await answerQuestion("what is the fee-free cancellation window?", {
      index: loadPolicyIndex(),
      searchUrl: "http://127.0.0.1:9",
      actionsUrl: "http://127.0.0.1:9",
      fetchImpl: async () => {
        throw new Error("no service");
      },
    });
    expect(answer.mode).toBe("local");
    expect(answer.tools).toEqual([]);
    expect(answer.citations[0]?.heading).toBe("Fee-free window");
    expect(answer.text).toMatch(/without a fee/i);
  });

  it("falls back to local retrieval when the model cannot be reached", async () => {
    const model: ModelClient = {
      async embed() {
        throw new Error("embeddings unavailable");
      },
      async complete() {
        throw new Error("model unavailable");
      },
    };
    const answer = await answerQuestion("what is the fee-free cancellation window?", {
      index: loadPolicyIndex(),
      searchUrl: "http://127.0.0.1:9",
      actionsUrl: "http://127.0.0.1:9",
      fetchImpl: async () => {
        throw new Error("no service");
      },
      model,
    });
    expect(answer.mode).toBe("local");
    expect(answer.citations[0]?.heading).toBe("Fee-free window");
  });

  it("lets a model call search and actions as tools", async () => {
    const store = new MemoryStore();
    const urls = await boot(store);
    let calls = 0;
    const model: ModelClient = {
      async embed(input) {
        return input.map(() => [1, 0, 0]);
      },
      async complete(messages) {
        calls += 1;
        const hasToolResult = messages.some((message) => message.role === "tool");
        if (!hasToolResult) {
          return {
            content: "",
            toolCalls: [
              { id: "search-1", name: "search_desk", arguments: JSON.stringify({ query: "LH-1871" }) },
              {
                id: "action-1",
                name: "perform_action",
                arguments: JSON.stringify({ name: "assess_cancellation", reservationId: "LH-1871" }),
              },
            ],
          };
        }
        return { content: "LH-1871 can be released without a fee.", toolCalls: [] };
      },
    };
    const answer = await answerQuestion("can I cancel LH-1871 without a fee?", {
      index: loadPolicyIndex(),
      searchUrl: urls.search,
      actionsUrl: urls.actions,
      token,
      model,
    });
    expect(calls).toBe(2);
    expect(answer.mode).toBe("model");
    expect(answer.text).toMatch(/without a fee/i);
    expect(answer.tools.some((tool) => tool.service === "search" && tool.ok)).toBe(true);
    expect(answer.tools.some((tool) => tool.name === "assess_cancellation" && tool.ok)).toBe(true);
    expect(store.read().reservations.find((item) => item.id === "LH-1871")?.status).toBe("confirmed");
  });

  it("assesses a cancellation without changing the stay", async () => {
    const store = new MemoryStore();
    const urls = await boot(store);
    const anonymous = await fetch(`http://127.0.0.1:${urls.docs}/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "what is the late checkout policy?" }),
    });
    expect(anonymous.status).toBe(401);
    const answer = await ask(urls.docs, "can I cancel LH-1871 without a fee?");
    expect(answer.mode).toBe("local");
    expect(answer.tools.some((tool) => tool.name === "assess_cancellation" && tool.ok)).toBe(true);
    expect(answer.tools.some((tool) => tool.service === "search")).toBe(true);
    expect(answer.text).toMatch(/no fee/i);
    expect(store.read().reservations.find((item) => item.id === "LH-1871")?.status).toBe("confirmed");
  });

  it("checks a guest in when the question is an order and cites identification", async () => {
    const store = new MemoryStore();
    const urls = await boot(store);
    const answer = await ask(urls.docs, "check in LH-1842 and quote the identification rule");
    expect(answer.tools.some((tool) => tool.name === "check_in" && tool.ok)).toBe(true);
    expect(answer.citations.some((citation) => /identification/i.test(`${citation.heading} ${citation.excerpt}`))).toBe(
      true,
    );
    expect(answer.text).toMatch(/in house/i);
    expect(store.read().reservations.find((item) => item.id === "LH-1842")?.status).toBe("in_house");
    expect(store.read().rooms.find((room) => room.number === "214")?.status).toBe("occupied");
  });
});

async function boot(store: MemoryStore): Promise<{ docs: number; search: string; actions: string }> {
  const search = createSearchServer(store, { secret });
  const actions = createActionsServer(store, { secret });
  const searchPort = await listen(search, 0);
  const actionsPort = await listen(actions, 0);
  const docs = createDocsServer({
    searchUrl: `http://127.0.0.1:${searchPort}`,
    actionsUrl: `http://127.0.0.1:${actionsPort}`,
    secret,
  });
  const docsPort = await listen(docs, 0);
  servers = [search, actions, docs];
  return {
    docs: docsPort,
    search: `http://127.0.0.1:${searchPort}`,
    actions: `http://127.0.0.1:${actionsPort}`,
  };
}

async function ask(port: number, question: string): Promise<{
  mode: string;
  text: string;
  citations: { heading: string; excerpt: string }[];
  tools: { service: string; name: string; ok: boolean }[];
}> {
  const response = await fetch(`http://127.0.0.1:${port}/ask`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ question }),
  });
  expect(response.status).toBe(200);
  return response.json() as Promise<{
    mode: string;
    text: string;
    citations: { heading: string; excerpt: string }[];
    tools: { service: string; name: string; ok: boolean }[];
  }>;
}
