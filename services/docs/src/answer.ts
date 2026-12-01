import type { Command, SearchResponse } from "@lumen/domain";
import { isCommand } from "@lumen/domain";
import { routePaletteQuery } from "@lumen/palette";
import { selectSentences, type Bm25Index, type Chunk } from "@lumen/retrieval";
import { openAiClient, type ModelClient, type ModelMessage, type ToolSpec } from "./model.js";

export interface Citation {
  id: string;
  title: string;
  heading: string;
  excerpt: string;
}

export interface ToolNote {
  service: "search" | "actions";
  name: string;
  ok: boolean;
  detail: string;
}

export interface DocsAnswer {
  question: string;
  text: string;
  citations: Citation[];
  tools: ToolNote[];
  mode: "model" | "local";
}

export interface ActionPayload {
  ok: boolean;
  message: string;
}

export interface AnswerDeps {
  index: Bm25Index;
  searchUrl: string;
  actionsUrl: string;
  token?: string;
  fetchImpl?: typeof fetch;
  model?: ModelClient | null;
}

const TOOLS: ToolSpec[] = [
  {
    name: "search_desk",
    description: "Search Harbor House rooms, reservations, guests, and staff requests.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "The lookup, such as a room number, guest, or stay id." } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "perform_action",
    description:
      "Run one desk command as the signed-in staff member. Use assess_check_in or assess_cancellation when the person is asking whether something is allowed. Do not invent commands.",
    parameters: {
      type: "object",
      properties: {
        name: {
          type: "string",
          enum: [
            "check_in",
            "check_out",
            "assign_room",
            "cancel_reservation",
            "assess_check_in",
            "assess_cancellation",
            "create_reservation",
            "log_staff_request",
            "advance_staff_request",
            "waive_fee",
            "override_check_in",
          ],
        },
        reservationId: { type: "string" },
        roomNumber: { type: "string" },
        guestName: { type: "string" },
        arrival: { type: "string" },
        departure: { type: "string" },
        adults: { type: "number" },
        kind: { type: "string" },
        summary: { type: "string" },
        requestId: { type: "string" },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
];

const vectors = new Map<string, number[]>();

export async function answerQuestion(question: string, deps: AnswerDeps): Promise<DocsAnswer> {
  const model = resolveModel(deps);
  if (model) {
    try {
      return await answerWithModel(question, deps, model);
    } catch {
      return answerLocally(question, deps);
    }
  }
  return answerLocally(question, deps);
}

export function answerLocally(question: string, deps: AnswerDeps): Promise<DocsAnswer> {
  return composeLocalAnswer(question, deps);
}

function resolveModel(deps: AnswerDeps): ModelClient | null {
  if (deps.model === null) return null;
  if (deps.model) return deps.model;
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) return null;
  return openAiClient(key);
}

async function answerWithModel(question: string, deps: AnswerDeps, model: ModelClient): Promise<DocsAnswer> {
  const ranked = await rankByEmbedding(question, deps.index, model);
  const citations = citationsFrom(ranked, question);
  const tools: ToolNote[] = [];
  const messages: ModelMessage[] = [
    {
      role: "system",
      content: [
        "You are the Harbor House operations desk. Answer the signed-in staff member from the policy passages and from tool results.",
        "House rules come from the passages. Live rooms, stays, guests, and requests come from search_desk.",
        "Use perform_action to carry out an instruction or to assess whether a stay can be checked in or cancelled.",
        "A question about whether something is allowed must use assess_check_in or assess_cancellation, not the mutating command.",
        "If a tool fails, say so plainly. Do not invent a rule, a rate, or a record.",
        "",
        "Policy passages:",
        citations.map((citation) => `${citation.title} — ${citation.heading}. ${citation.excerpt}`).join("\n\n") ||
          "No passage matched.",
      ].join("\n"),
    },
    { role: "user", content: question },
  ];

  for (let step = 0; step < 4; step += 1) {
    const turn = await model.complete(messages, TOOLS);
    if (!turn.toolCalls.length) {
      const text = turn.content || localText(citations, false);
      return { question, text, citations, tools, mode: "model" };
    }
    messages.push({ role: "assistant", content: turn.content, toolCalls: turn.toolCalls });
    for (const call of turn.toolCalls) {
      const note = await runTool(call.name, call.arguments, question, deps);
      tools.push(note);
      messages.push({ role: "tool", toolCallId: call.id, content: note.detail });
    }
  }

  const final = await model.complete(
    [...messages, { role: "user", content: "Answer now from the passages and tool results above." }],
    [],
  );
  return {
    question,
    text: final.content || localText(citations, false),
    citations,
    tools,
    mode: "model",
  };
}

async function composeLocalAnswer(question: string, deps: AnswerDeps): Promise<DocsAnswer> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const route = routePaletteQuery(question);
  const passages = deps.index.search(question, 3);
  const citations = citationsFrom(
    passages.map((hit) => hit.chunk),
    question,
  );
  const tools: ToolNote[] = [];

  let actionNote = "";
  if (route.action) {
    const command = route.execute ? route.action : assessmentFor(route.action);
    if (command) {
      const result = await postAction(fetchImpl, deps.actionsUrl, command, deps.token);
      tools.push({ service: "actions", name: command.name, ok: result.ok, detail: result.message });
      actionNote = result.message;
    }
  }

  let searchNote = "";
  if (needsSearch(question, Boolean(route.action))) {
    const result = await getSearch(fetchImpl, deps.searchUrl, question, deps.token);
    const top = result.hits[0];
    searchNote = top ? `Desk record: ${top.title}. ${top.subtitle}.` : "No matching desk record.";
    tools.push({ service: "search", name: "search", ok: true, detail: searchNote });
  }

  return {
    question,
    text: localText(citations, route.execute, actionNote, searchNote),
    citations,
    tools,
    mode: "local",
  };
}

function localText(citations: Citation[], executed: boolean, actionNote = "", searchNote = ""): string {
  const policyBit = citations[0]
    ? `${citations[0].title} — ${citations[0].heading}. ${citations[0].excerpt}`.trim()
    : "Nothing in the Harbor House policy set matches that.";
  const ordered = executed ? [actionNote, policyBit, searchNote] : [policyBit, actionNote, searchNote];
  return ordered.filter(Boolean).join("\n\n");
}

async function rankByEmbedding(question: string, index: Bm25Index, model: ModelClient): Promise<Chunk[]> {
  const chunks = index.documents();
  const missing = chunks.filter((chunk) => !vectors.has(cacheKey(chunk)));
  if (missing.length) {
    const embedded = await model.embed(missing.map((chunk) => passageText(chunk)));
    missing.forEach((chunk, position) => {
      const vector = embedded[position];
      if (vector) vectors.set(cacheKey(chunk), vector);
    });
  }
  const [queryVector] = await model.embed([question]);
  if (!queryVector) return chunks.slice(0, 4);
  return chunks
    .map((chunk) => ({ chunk, score: cosine(queryVector, vectors.get(cacheKey(chunk)) ?? []) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((hit) => hit.chunk);
}

async function runTool(name: string, rawArguments: string, question: string, deps: AnswerDeps): Promise<ToolNote> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  let args: unknown = {};
  try {
    args = rawArguments ? (JSON.parse(rawArguments) as unknown) : {};
  } catch {
    return { service: name === "search_desk" ? "search" : "actions", name, ok: false, detail: "The tool arguments were not valid JSON." };
  }
  if (name === "search_desk") {
    const query = typeof (args as { query?: unknown }).query === "string" ? (args as { query: string }).query : question;
    const result = await getSearch(fetchImpl, deps.searchUrl, query, deps.token);
    const detail = result.hits.length
      ? result.hits
          .slice(0, 6)
          .map((hit) => `${hit.title}. ${hit.subtitle}.`)
          .join(" ")
      : "No matching desk record.";
    return { service: "search", name: "search", ok: true, detail };
  }
  if (name === "perform_action") {
    const command = commandFrom(args);
    if (!command) {
      return { service: "actions", name: "perform_action", ok: false, detail: "That command is not on the desk." };
    }
    const result = await postAction(fetchImpl, deps.actionsUrl, command, deps.token);
    return { service: "actions", name: command.name, ok: result.ok, detail: result.message };
  }
  return { service: "actions", name, ok: false, detail: "That tool is not available." };
}

function commandFrom(value: unknown): Command | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const nested = record.command;
  const source = nested && typeof nested === "object" ? (nested as Record<string, unknown>) : record;
  if (!isCommand(source)) return null;
  return source;
}

function citationsFrom(chunks: Chunk[], question: string): Citation[] {
  return chunks.map((chunk) => ({
    id: chunk.id,
    title: chunk.title,
    heading: chunk.heading,
    excerpt: excerptFor(chunk.text, question),
  }));
}

function needsSearch(question: string, hasAction: boolean): boolean {
  return hasAction || /\b(?:LH-\d+|SR-\d+)\b/i.test(question) || /\broom\s+\d{3}\b/i.test(question);
}

function assessmentFor(command: Command): Command | null {
  if (command.name === "check_in") return { name: "assess_check_in", reservationId: command.reservationId };
  if (command.name === "cancel_reservation") {
    return { name: "assess_cancellation", reservationId: command.reservationId };
  }
  return null;
}

function excerptFor(text: string, question: string): string {
  const selected = selectSentences(text, question, 2);
  return (selected || text).replace(/\s+/g, " ").slice(0, 420);
}

function passageText(chunk: Chunk): string {
  return `${chunk.title}\n${chunk.heading}\n${chunk.text}`;
}

function cacheKey(chunk: Chunk): string {
  return `${chunk.id}:${chunk.text.length}:${chunk.text.slice(0, 24)}`;
}

function cosine(left: number[], right: number[]): number {
  const length = Math.min(left.length, right.length);
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  const denom = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
  return denom ? dot / denom : 0;
}

async function postAction(
  fetchImpl: typeof fetch,
  actionsUrl: string,
  command: Command,
  token?: string,
): Promise<ActionPayload> {
  try {
    const response = await fetchImpl(new URL("/actions", actionsUrl), {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(command),
    });
    const body = (await response.json()) as Partial<ActionPayload>;
    return { ok: Boolean(body.ok), message: body.message || "The actions service returned no message." };
  } catch {
    return { ok: false, message: "The actions service is not reachable." };
  }
}

async function getSearch(
  fetchImpl: typeof fetch,
  searchUrl: string,
  question: string,
  token?: string,
): Promise<SearchResponse> {
  try {
    const url = new URL("/search", searchUrl);
    url.searchParams.set("q", question);
    const response = await fetchImpl(url, { headers: authHeaders(token) });
    return (await response.json()) as SearchResponse;
  } catch {
    return { businessDate: "", query: question, hits: [] };
  }
}

function authHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}
