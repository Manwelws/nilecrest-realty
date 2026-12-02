import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { roleLabels, type AgentRole } from "./api/auth";

const demoPassword = "DemoPass123!";
const demoAccounts: Array<{ role: AgentRole; email: string }> = [
  { role: "admin", email: "admin@nilecrest.eg" },
  { role: "branch_manager", email: "manager@nilecrest.eg" },
  { role: "team_lead", email: "lead.cairo@nilecrest.eg" },
  { role: "senior_broker", email: "senior.cairo@nilecrest.eg" },
  { role: "broker", email: "broker.cairo@nilecrest.eg" },
];

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-teal-700 text-sm font-bold text-white">
        NC
      </span>
      <span className="text-base font-semibold tracking-tight">NileCrest Realty</span>
    </div>
  );
}

interface LoginPageProps {
  banner: ReactNode;
  submitting: boolean;
  onSignIn: (email: string, password: string) => void;
}

export default function LoginPage({ banner, submitting, onSignIn }: LoginPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const signInButton = useRef<HTMLButtonElement>(null);

  function fillDemo(accountEmail: string) {
    setEmail(accountEmail);
    setPassword(demoPassword);
    signInButton.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!submitting) onSignIn(email.trim(), password);
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-6 sm:px-8 sm:py-12">
      <div className="grid w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-28px_rgba(15,23,42,0.35)] md:grid-cols-2">
        <section className="p-5 sm:p-9 lg:p-11" aria-labelledby="login-heading">
          <Brand />
          <div className="mb-6 mt-8 md:mt-12">
            <h1 id="login-heading" className="text-3xl font-semibold tracking-tight">Sign in</h1>
            <p className="mt-2 text-sm text-slate-600">Use your Agent account to open the brokerage workspace.</p>
          </div>
          {banner}
          <span role="status" className="sr-only">{submitting ? "Signing in…" : ""}</span>
          <form onSubmit={submit} aria-busy={submitting} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium">Email address</label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                required
                onChange={(event) => setEmail(event.target.value)}
                className="form-input"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium">Password</label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                required
                onChange={(event) => setPassword(event.target.value)}
                className="form-input"
              />
            </div>
            <button ref={signInButton} type="submit" disabled={submitting} className="primary-button w-full gap-2">
              {submitting && (
                <span aria-hidden="true" className="size-4 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
              )}
              {submitting ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </section>

        <section className="min-w-0 border-t border-slate-200 bg-teal-50/50 p-5 sm:p-9 md:border-l md:border-t-0 lg:p-11" aria-labelledby="demo-heading">
          <h2 id="demo-heading" className="text-xl font-semibold tracking-tight">Demo Credentials</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Choose a role to fill in its email and the shared password <code className="whitespace-nowrap font-semibold text-teal-950">{demoPassword}</code>.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table aria-labelledby="demo-heading" className="w-full text-left text-sm">
              <thead className="sr-only">
                <tr><th scope="col">Role and email</th><th scope="col">Action</th></tr>
              </thead>
              <tbody className="divide-y divide-teal-100 border-y border-teal-100">
                {demoAccounts.map(({ role, email: accountEmail }) => (
                  <tr key={role}>
                    <th scope="row" className="py-3 pr-2 font-normal">
                      <span className="role-badge">{roleLabels[role]}</span>
                      <span className="mt-1 block break-all text-xs text-slate-700">{accountEmail}</span>
                    </th>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Fill ${roleLabels[role]} credentials`}
                        disabled={submitting}
                        onClick={() => fillDemo(accountEmail)}
                        className="secondary-button"
                      >
                        Fill
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
