import { applyEvent, touchedIds, type Command, type DomainEvent, type HotelState } from "@lumen/domain";
import { useEffect, useRef, useState } from "react";

const actionsUrl = import.meta.env.VITE_ACTIONS_URL ?? "http://localhost:4002";

export function useHotelModel(token: string): {
  state: HotelState | null;
  error: string | null;
  fresh: ReadonlySet<string>;
  notice: string | null;
  noticeOk: boolean;
  pending: boolean;
  run: (command: Command) => Promise<void>;
} {
  const [state, setState] = useState<HotelState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeOk, setNoticeOk] = useState(true);
  const [pending, setPending] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    let closed = false;
    const timers = new Set<number>();

    const mark = (ids: string[]) => {
      if (!ids.length) return;
      setFresh((current) => new Set([...current, ...ids]));
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        setFresh((current) => {
          const next = new Set(current);
          for (const id of ids) next.delete(id);
          return next;
        });
      }, 2200);
      timers.add(timer);
    };

    const load = async () => {
      const response = await fetch(`${actionsUrl}/state`, { headers: { authorization: `Bearer ${token}` } });
      if (response.status === 401) throw new Error("Sign in required.");
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as HotelState;
      if (closed) return;
      loaded.current = true;
      setState(next);
      setError(null);
    };

    const connect = async () => {
      while (!closed) {
        try {
          if (!loaded.current) await load();
          const response = await fetch(`${actionsUrl}/events`, {
            headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
          });
          if (response.status === 401) {
            if (!closed) setError("Sign in required.");
            return;
          }
          if (!response.ok || !response.body) throw new Error("stream");
          await load();
          await readEvents(response.body, (event) => {
            if (closed) return;
            setState((current) => (current ? applyEvent(current, event) : current));
            mark(touchedIds(event));
          }, () => closed);
        } catch {
          if (!closed && !loaded.current) {
            setError("The actions service is not reachable. Run npm run dev from the repository root.");
          }
        }
        if (closed) return;
        await delay(1500);
      }
    };

    void connect();
    return () => {
      closed = true;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [token]);

  const run = async (command: Command) => {
    setPending(true);
    try {
      const response = await fetch(`${actionsUrl}/actions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(command),
      });
      const body = (await response.json()) as { ok?: boolean; message?: string };
      setNotice(body.message || "The desk returned no message.");
      setNoticeOk(Boolean(body.ok));
    } catch {
      setNotice("The actions service is not reachable.");
      setNoticeOk(false);
    } finally {
      setPending(false);
    }
  };

  return { state, error, fresh, notice, noticeOk, pending, run };
}

async function readEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: DomainEvent) => void,
  closed: () => boolean,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (!closed()) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const line = frame.split("\n").find((item) => item.startsWith("data:"));
      if (!line) continue;
      onEvent(JSON.parse(line.slice(5).trim()) as DomainEvent);
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
