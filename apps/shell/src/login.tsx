import { SEEDED_STAFF, SESSION_KEY, type StaffProfile } from "@lumen/auth/staff";
import { BUSINESS_DATE, formatLongDate } from "@lumen/domain";
import { useState } from "react";

const authUrl = import.meta.env.VITE_AUTH_URL ?? "http://localhost:4004";

export interface DeskSession {
  token: string;
  staff: StaffProfile;
}

export function Login({ onSuccess }: { onSuccess: (session: DeskSession) => void }) {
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
      const session = { token: body.token, staff: body.staff };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      onSuccess(session);
    } catch {
      setError("The auth service is not reachable.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="gate">
      <section className="gate-story">
        <div className="brand brand-light">
          <Mark />
          <div>
            <p className="eyebrow">Lumen</p>
            <h1>Harbor House</h1>
          </div>
        </div>
        <p className="gate-kicker">Seacliff operations</p>
        <h2>The desk for the people on shift.</h2>
        <p className="gate-copy">
          Rooms, stays, and the house rules, under your own name. Front desk checks guests in. A manager can also waive
          a balance or override a room that is not yet clean.
        </p>
        <dl className="gate-facts">
          <div>
            <dt>Property</dt>
            <dd>18 Lantern Walk</dd>
          </div>
          <div>
            <dt>Business date</dt>
            <dd>{formatLongDate(BUSINESS_DATE)}</dd>
          </div>
          <div>
            <dt>House</dt>
            <dd>17 rooms</dd>
          </div>
        </dl>
      </section>
      <section className="gate-panel">
        <form
          className="gate-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(username, password);
          }}
        >
          <p className="eyebrow">Sign in</p>
          <h2>Open your watch</h2>
          <label>
            Username
            <input
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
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
          {error ? <p className="gate-error">{error}</p> : null}
          <button className="gate-submit" type="submit" disabled={pending}>
            {pending ? "Checking the watch…" : "Sign in"}
          </button>
        </form>
        <div className="samples">
          <p>Sample watches</p>
          {SEEDED_STAFF.map((staff) => (
            <button
              key={staff.id}
              type="button"
              disabled={pending}
              onClick={() => {
                setUsername(staff.username);
                setPassword(staff.password);
                void submit(staff.username, staff.password);
              }}
            >
              <strong>{staff.name}</strong>
              <span>{staff.role === "manager" ? "Manager" : "Front desk"}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

export function Mark() {
  return (
    <svg className="mark" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" rx="11" fill="#12343a" />
      <rect x="10" y="8" width="16" height="20" rx="3" fill="none" stroke="#f4efe6" strokeWidth="1.4" />
      <path d="M10 18h16" stroke="#e2a15a" strokeWidth="1.6" />
      <path d="M18 8v4" stroke="#f4efe6" strokeWidth="1.4" />
    </svg>
  );
}
