import { useCallback, useEffect, useState, type AnchorHTMLAttributes } from "react";

export type Navigate = (path: string, replace?: boolean) => void;

export function useLocation() {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate: Navigate = useCallback((destination, replace = false) => {
    if (window.location.pathname === destination) return;
    if (replace) {
      window.history.replaceState(null, "", destination);
    } else {
      window.history.pushState(null, "", destination);
    }
    setPath(destination);
  }, []);

  return { path, navigate };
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
