import { useCallback, useEffect, useRef, useState, type AnchorHTMLAttributes } from "react";
import type { AgentRole } from "./api/auth";

export type Navigate = (path: string, replace?: boolean) => void;

const loginPath = "/login";
export const dashboardPath = "/dashboard";

interface Workspace {
  path: string;
  label: string;
  title: string;
  empty?: string;
  roles?: readonly AgentRole[];
}

export const workspaces: readonly Workspace[] = [
  { path: dashboardPath, label: "Dashboard", title: "Dashboard" },
  { path: "/properties", label: "Properties", title: "Properties", empty: "Property listings will appear here." },
  { path: "/deals", label: "Deals", title: "Deals", empty: "Finalized deals will appear here." },
  { path: "/clients", label: "Clients", title: "Clients", empty: "The client directory will appear here." },
  { path: "/sellers", label: "Sellers, Projects & Locations", title: "Sellers, Projects & Locations", empty: "Sellers, Projects and Locations will appear here." },
  {
    path: "/organization",
    label: "Organization",
    title: "Organization & Offboarding",
    empty: "Branch, Team and Agent management will appear here.",
    roles: ["admin", "branch_manager"],
  },
];

export function canAccessWorkspace(workspace: Workspace, role: AgentRole) {
  return workspace.roles?.includes(role) ?? true;
}

export function redirectPath(path: string, hasSession: boolean) {
  if (!hasSession && path !== loginPath) return loginPath;
  if (hasSession && (path === "/" || path === loginPath)) return dashboardPath;
}

export interface AppLocation {
  path: string;
}

export function useLocation() {
  const [location, setLocation] = useState<AppLocation>(() => ({ path: window.location.pathname }));
  const currentLocation = useRef(location);

  const updateLocation = useCallback((path: string) => {
    if (path !== currentLocation.current.path) {
      currentLocation.current = { path };
      setLocation(currentLocation.current);
    }
    return currentLocation.current;
  }, []);

  const isCurrentLocation = useCallback((location: AppLocation) => currentLocation.current === location, []);

  useEffect(() => {
    const onPopState = () => updateLocation(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [updateLocation]);

  const navigate = useCallback((destination: string, replace = false) => {
    if (window.location.pathname !== destination) {
      if (replace) window.history.replaceState(null, "", destination);
      else window.history.pushState(null, "", destination);
    }
    return updateLocation(destination);
  }, [updateLocation]);

  return { location, navigate, isCurrentLocation };
}

interface AppLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  navigate: Navigate;
}

export function AppLink({ href, navigate, ...props }: AppLinkProps) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        navigate(href);
      }}
    />
  );
}
