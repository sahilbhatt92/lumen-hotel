import { SEEDED_STAFF, SESSION_KEY, type StaffProfile } from "@lumen/auth/staff";
import { useEffect, useState, type ReactNode } from "react";

const authUrl = import.meta.env.VITE_AUTH_URL ?? "http://localhost:4004";

export interface DeskSession {
  token: string;
  staff: StaffProfile;
}

export function StandaloneGate({ children }: { children: (session: DeskSession) => ReactNode }) {
  const [session, setSession] = useState<DeskSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = readSaved();
    if (!saved) {
      setReady(true);
      return;
    }
    fetch(`${authUrl}/me`, { headers: { authorization: `Bearer ${saved.token}` } })
      .then((response) => {
        if (!response.ok) {
          sessionStorage.removeItem(SESSION_KEY);
          setSession(null);
          return;
        }
        setSession(saved);
      })
      .catch(() => setSession(saved))
      .finally(() => setReady(true));
  }, []);

  if (!ready) return <p className="banner">Opening the operations desk…</p>;
  if (!session) return <GateCard onSuccess={setSession} />;
  return children(session);
}

function GateCard({ onSuccess }: { onSuccess: (session: DeskSession) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const submit = async (nextUsername: string, nextPassword: string) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch(`${authUrl}/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: nextUsername, password: nextPassword }),
      });
      const body = (await response.json()) as { message?: string; token?: string; staff?: StaffProfile };
      if (!response.ok || !body.token || !body.staff) {
        setError(body.message || "The desk could not sign you in.");
        return;
      }
      const next = { token: body.token, staff: body.staff };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
      onSuccess(next);
    } catch {
      setError("The auth service is not reachable.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="gate-wrap">
      <form
        className="gate-card"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(username, password);
        }}
      >
        <p className="kicker">Lumen</p>
        <h1>Operations desk</h1>
        <label>
          Username
          <input value={username} autoComplete="username" onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button className="primary" type="submit" disabled={pending}>
          Sign in
        </button>
        {SEEDED_STAFF.map((staff) => (
          <button
            key={staff.id}
            className="sample"
            type="button"
            disabled={pending}
            onClick={() => void submit(staff.username, staff.password)}
          >
            <strong>{staff.name}</strong>
            <span>{staff.role === "manager" ? "Manager" : "Front desk"}</span>
          </button>
        ))}
      </form>
    </main>
  );
}

function readSaved(): DeskSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeskSession;
    if (!parsed.token || !parsed.staff) return null;
    return parsed;
  } catch {
    return null;
  }
}
