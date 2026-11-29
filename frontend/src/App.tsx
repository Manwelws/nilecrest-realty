import { useEffect, useState } from "react";
import { fetchProfile, signIn, type AgentProfile } from "./api/auth";
import { ApiError } from "./api/client";
import { ErrorBanner, SuccessToast } from "./Feedback";
import LoginPage, { Brand } from "./LoginPage";
import { useLocation } from "./navigation";
import WorkspaceShell from "./WorkspaceShell";

const tokenKey = "nilecrest.access_token";

type Session =
  | { kind: "guest" }
  | { kind: "loading" | "unavailable"; token: string }
  | { kind: "active"; agent: AgentProfile };

function readSession(): Session {
  try {
    const token = window.sessionStorage.getItem(tokenKey);
    if (token) return { kind: "loading", token };
  } catch {
    // Sign-in still works for this page when browser storage is disabled.
  }
  return { kind: "guest" };
}

function storeToken(token: string | null) {
  try {
    if (token) window.sessionStorage.setItem(tokenKey, token);
    else window.sessionStorage.removeItem(tokenKey);
  } catch {
    // Session storage is optional for using the current page.
  }
}

export default function App() {
  const [session, setSession] = useState<Session>(readSession);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const [toast, setToast] = useState<string>();
  const { path, navigate } = useLocation();

  useEffect(() => {
    if (session.kind !== "loading") return;
    const controller = new AbortController();
    const { token } = session;
    void fetchProfile(token, controller.signal).then(
      (agent) => {
        if (!controller.signal.aborted) setSession({ kind: "active", agent });
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof ApiError ? failure.message : "Could not verify your session.");
        if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) {
          storeToken(null);
          setSession({ kind: "guest" });
        } else {
          setSession({ kind: "unavailable", token });
        }
      },
    );
    return () => controller.abort();
  }, [session]);

  useEffect(() => {
    if (session.kind === "guest") {
      document.title = "Sign in · NileCrest Realty";
      navigate("/login", true);
    } else if (session.kind === "active" && (path === "/" || path === "/login")) {
      navigate("/dashboard", true);
    }
  }, [navigate, path, session.kind]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function handleSignIn(email: string, password: string) {
    setSubmitting(true);
    setError(undefined);
    try {
      const { access_token, agent } = await signIn(email, password);
      storeToken(access_token);
      setSession({ kind: "active", agent });
      setToast("Signed in successfully.");
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Sign-in failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSignOut() {
    storeToken(null);
    setError(undefined);
    setToast("Signed out.");
    setSession({ kind: "guest" });
  }

  const banner = <ErrorBanner message={error} onDismiss={() => setError(undefined)} />;

  return (
    <>
      {session.kind === "guest" ? (
        <LoginPage banner={banner} submitting={submitting} onSignIn={handleSignIn} />
      ) : session.kind === "active" ? (
        <WorkspaceShell
          agent={session.agent}
          path={path === "/" || path === "/login" ? "/dashboard" : path}
          navigate={navigate}
          banner={banner}
          onSignOut={handleSignOut}
        />
      ) : (
        <main className="mx-auto flex min-h-screen max-w-lg items-center p-6">
          <section className="w-full rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <Brand />
            <h1 className="mb-5 mt-6 text-xl font-semibold">
              {session.kind === "loading" ? "Checking your session" : "Session unavailable"}
            </h1>
            {banner}
            {session.kind === "loading" ? (
              <div role="status" className="space-y-2.5">
                <span className="sr-only">Verifying your Agent account…</span>
                <div aria-hidden="true" className="h-2 w-4/5 rounded bg-slate-200 motion-safe:animate-pulse" />
                <div aria-hidden="true" className="h-2 w-3/5 rounded bg-slate-200 motion-safe:animate-pulse" />
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <button type="button" className="primary-button" onClick={() => {
                  setError(undefined);
                  setSession({ kind: "loading", token: session.token });
                }}>
                  Retry
                </button>
                <button type="button" className="secondary-button" onClick={handleSignOut}>Sign out</button>
              </div>
            )}
          </section>
        </main>
      )}
      <SuccessToast message={toast} />
    </>
  );
}
