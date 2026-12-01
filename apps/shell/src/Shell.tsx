import { SESSION_KEY, roleLabel, type StaffProfile } from "@lumen/auth/staff";
import { BUSINESS_DATE, formatLongDate, type DeskSection } from "@lumen/domain";
import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Login, Mark, type DeskSession } from "./login.js";
import { CommandPalette } from "./palette.js";

const SECTIONS: { id: DeskSection; label: string; hint: string; path: string }[] = [
  { id: "today", label: "Today", hint: "Occupancy", path: "/" },
  { id: "rooms", label: "Rooms", hint: "Floors", path: "/rooms" },
  { id: "reservations", label: "Reservations", hint: "Stays", path: "/reservations" },
  { id: "guests", label: "Guests", hint: "People", path: "/guests" },
  { id: "requests", label: "Requests", hint: "House", path: "/requests" },
];

const actionsUrl = import.meta.env.VITE_ACTIONS_URL ?? "http://localhost:4002";
const authUrl = import.meta.env.VITE_AUTH_URL ?? "http://localhost:4004";

export function Shell() {
  const auth = useSession();
  if (!auth.ready) return <p className="boot">Opening Harbor House…</p>;
  if (!auth.session) return <Login onSuccess={auth.setSession} />;
  return <DeskFrame session={auth.session} onSignOut={auth.signOut} />;
}

function DeskFrame({ session, onSignOut }: { session: DeskSession; onSignOut: () => void }) {
  const [section, setSection] = useSection();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [linked, setLinked] = useState(false);
  const Desk = useMemo(() => lazy(() => import("operations/OperationsDesk")), [attempt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let closed = false;
    const ping = async () => {
      try {
        const response = await fetch(`${actionsUrl}/health`);
        if (!closed) setLinked(response.ok);
      } catch {
        if (!closed) setLinked(false);
      }
    };
    void ping();
    const timer = window.setInterval(() => void ping(), 15000);
    return () => {
      closed = true;
      window.clearInterval(timer);
    };
  }, []);

  const initials = session.staff.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <Mark />
          <div>
            <p className="eyebrow">Lumen</p>
            <h1>Harbor House</h1>
          </div>
        </div>
        <p className="property-line">Seacliff · 17 rooms</p>
        <nav>
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              className={item.id === section ? "nav is-active" : "nav"}
              onClick={() => {
                setFocusId(null);
                setSection(item.id);
              }}
            >
              <span>{item.label}</span>
              <small>{item.hint}</small>
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <div className="who">
            <span className={session.staff.role === "manager" ? "avatar is-manager" : "avatar"}>{initials}</span>
            <div>
              <strong>{session.staff.name}</strong>
              <span className="role">{roleLabel(session.staff.role)}</span>
            </div>
          </div>
          <button className="signout" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </aside>
      <section className="stage">
        <header className="top">
          <div>
            <p className="date">{formatLongDate(BUSINESS_DATE)}</p>
            <p className="shift">Business date · day watch</p>
          </div>
          <div className="top-actions">
            <span className={linked ? "link is-on" : "link"}>{linked ? "House live" : "House offline"}</span>
            <button className="ask" type="button" onClick={() => setOpen(true)}>
              Ask the desk
              <kbd>Ctrl K</kbd>
            </button>
          </div>
        </header>
        <div className="remote-host">
          <RemoteBoundary key={attempt} onRetry={() => setAttempt((value) => value + 1)}>
            <Suspense fallback={<p className="remote-fallback">Opening the operations desk…</p>}>
              <Desk section={section} focusId={focusId} session={session} />
            </Suspense>
          </RemoteBoundary>
        </div>
      </section>
      <CommandPalette
        open={open}
        token={session.token}
        staff={session.staff}
        onClose={() => setOpen(false)}
        onFocus={(next, id) => {
          setSection(next);
          setFocusId(id);
        }}
      />
    </div>
  );
}

function useSession(): {
  ready: boolean;
  session: DeskSession | null;
  setSession: (session: DeskSession) => void;
  signOut: () => void;
} {
  const [session, setSession] = useState<DeskSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = readSaved();
    if (!saved) {
      setReady(true);
      return;
    }
    let closed = false;
    fetch(`${authUrl}/me`, { headers: { authorization: `Bearer ${saved.token}` } })
      .then(async (response) => {
        if (closed) return;
        if (!response.ok) {
          sessionStorage.removeItem(SESSION_KEY);
          setSession(null);
          return;
        }
        const body = (await response.json()) as { staff?: StaffProfile };
        setSession(body.staff ? { token: saved.token, staff: body.staff } : saved);
      })
      .catch(() => {
        if (!closed) setSession(saved);
      })
      .finally(() => {
        if (!closed) setReady(true);
      });
    return () => {
      closed = true;
    };
  }, []);

  return {
    ready,
    session,
    setSession,
    signOut: () => {
      sessionStorage.removeItem(SESSION_KEY);
      setSession(null);
    },
  };
}

function readSaved(): DeskSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeskSession;
    if (!parsed.token || !parsed.staff?.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

function useSection(): [DeskSection, (section: DeskSection) => void] {
  const [section, setSectionState] = useState<DeskSection>(() => sectionFromPath(window.location.pathname));
  useEffect(() => {
    const onPop = () => setSectionState(sectionFromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const setSection = (next: DeskSection) => {
    const path = SECTIONS.find((item) => item.id === next)?.path ?? "/";
    if (window.location.pathname !== path) window.history.pushState({}, "", path);
    setSectionState(next);
  };
  return [section, setSection];
}

function sectionFromPath(path: string): DeskSection {
  return SECTIONS.find((item) => item.path === path)?.id ?? "today";
}

class RemoteBoundary extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="remote-error">
          <p>The operations desk has not joined the shell yet. It is a separate app on port 5174.</p>
          <button type="button" onClick={this.props.onRetry}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
