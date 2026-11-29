import { useEffect, useRef, useState, type ReactNode } from "react";
import { roleLabels, type AgentProfile } from "./api/auth";
import HealthCheck from "./HealthCheck";
import { Brand } from "./LoginPage";
import { AppLink, type Navigate } from "./navigation";

const workspaces = [
  { path: "/dashboard", label: "Dashboard", title: "Dashboard" },
  { path: "/properties", label: "Properties", title: "Properties", empty: "Property listings will appear here." },
  { path: "/deals", label: "Deals", title: "Deals", empty: "Finalized deals will appear here." },
  { path: "/clients", label: "Clients", title: "Clients", empty: "The client directory will appear here." },
  { path: "/sellers", label: "Sellers, Projects & Locations", title: "Sellers, Projects & Locations", empty: "Sellers, developments and locations will appear here." },
  { path: "/organization", label: "Organization", title: "Organization & Offboarding", empty: "Branch, Team and Agent management will appear here." },
] as const;

interface WorkspaceShellProps {
  agent: AgentProfile;
  path: string;
  navigate: Navigate;
  banner: ReactNode;
  onSignOut: () => void;
}

export default function WorkspaceShell({ agent, path, navigate, banner, onSignOut }: WorkspaceShellProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPath = useRef(path);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const canManage = agent.role === "admin" || agent.role === "branch_manager";
  const denied = path === "/organization" && !canManage;
  const page = workspaces.find((workspace) => workspace.path === path);
  const title = denied ? "Access denied" : page?.title ?? "Page not found";

  useEffect(() => {
    if (previousPath.current !== path) {
      previousPath.current = path;
      if (drawer.current?.open) drawer.current.close();
      heading.current?.focus();
    }
    document.title = `${title} · NileCrest Realty`;
  }, [path, title]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const onResize = () => {
      if (desktop.matches && drawer.current?.open) drawer.current.close();
    };
    desktop.addEventListener("change", onResize);
    return () => desktop.removeEventListener("change", onResize);
  }, []);

  function openDrawer() {
    drawer.current?.showModal();
    setDrawerOpen(true);
  }

  function workspaceNavigation(onNavigate: Navigate) {
    return (
      <nav aria-label="Brokerage workspaces" className="mt-8 grid gap-1.5">
        {workspaces.filter(({ path: workspace }) => canManage || workspace !== "/organization").map(({ path: workspace, label }) => (
          <AppLink
            key={workspace}
            href={workspace}
            navigate={onNavigate}
            aria-current={path === workspace ? "page" : undefined}
            className={`rounded-md px-3 py-2.5 text-sm font-medium focus-visible:outline-teal-200 ${path === workspace
              ? "bg-teal-800 text-white"
              : "text-teal-50 hover:bg-teal-900"}`}
          >
            {label}
          </AppLink>
        ))}
      </nav>
    );
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#workspace-content" className="sr-only z-40 rounded-md bg-white px-4 py-2 focus:not-sr-only focus:absolute focus:left-4 focus:top-4">
        Skip to workspace content
      </a>
      <aside className="sticky top-0 hidden h-screen overflow-y-auto bg-teal-950 px-5 py-6 text-white md:block">
        <Brand />
        {workspaceNavigation(navigate)}
      </aside>

      <div className="min-w-0">
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 lg:px-9">
          <button type="button" onClick={openDrawer} aria-haspopup="dialog" aria-controls="workspace-drawer" aria-expanded={drawerOpen} className="secondary-button md:hidden">
            Menu
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="break-words font-semibold">{agent.full_name}</p>
              <span className="role-badge">{roleLabels[agent.role]}</span>
            </div>
            <p className="mt-1 break-words text-sm text-slate-600">
              {agent.team_id === null ? "Brokerage-wide" : `${agent.branch_name} / ${agent.team_name}`}
            </p>
          </div>
          <button type="button" className="secondary-button shrink-0" onClick={onSignOut}>Sign out</button>
        </header>

        <main id="workspace-content" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-9">
          {banner}
          <h1 ref={heading} tabIndex={-1} className="mb-6 text-3xl font-semibold tracking-tight">{title}</h1>
          {denied || !page ? (
            <section className="max-w-xl rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
              <p className="mb-4 text-slate-700">
                {denied ? "Organization is available to Branch Managers and Admins." : "The requested workspace could not be found."}
              </p>
              <AppLink href="/dashboard" navigate={navigate} className="secondary-button">Back to Dashboard</AppLink>
            </section>
          ) : "empty" in page ? (
            <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600 sm:p-6">{page.empty}</p>
          ) : (
            <HealthCheck />
          )}
        </main>
      </div>

      <dialog
        ref={drawer}
        id="workspace-drawer"
        aria-label="Workspace navigation"
        className="fixed inset-y-0 left-0 right-auto m-0 h-full max-h-none w-[min(85vw,19rem)] max-w-none bg-teal-950 p-5 text-white backdrop:bg-slate-950/50"
        onClose={() => setDrawerOpen(false)}
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <Brand />
            <button type="button" className="rounded-md px-2 py-1.5 text-sm font-medium text-teal-50 hover:bg-teal-900 focus-visible:outline-teal-200" onClick={() => drawer.current?.close()}>
              Close
            </button>
          </div>
          {workspaceNavigation((destination) => {
            drawer.current?.close();
            navigate(destination);
          })}
        </div>
      </dialog>
    </div>
  );
}
