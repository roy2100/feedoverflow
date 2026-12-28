import { type Context } from "./context";
import { type ChildValue } from "./dom";
import { jsx, type JSX } from "./jsx-runtime";
import { computed, signal, type ReadonlySignal } from "./signal";

export type RouterMode = "hash" | "history" | "memory";

export interface NavigateOptions {
  mode?: RouterMode;
  replace?: boolean;
}

export interface RouteDefinition {
  path: string;
  component: (props: { params: Record<string, string> }, ctx: Context) => ChildValue;
}

export interface RouterProps {
  routes: RouteDefinition[];
  fallback?: (props: { path: string }, ctx: Context) => ChildValue;
  mode?: RouterMode;
}

export interface RouterInstance {
  /** Full normalized route including query string (e.g. "/metrics?type=sleep"). */
  readonly currentRoute: ReadonlySignal<string>;
  /** Pathname portion only (e.g. "/metrics"); unchanged when only query/hash changes. */
  readonly pathname: ReadonlySignal<string>;
  /** Query string portion including leading "?" (e.g. "?type=sleep"), or "". */
  readonly search: ReadonlySignal<string>;
  navigate(path: string, options?: NavigateOptions): void;
  Router(props: RouterProps, ctx: Context): JSX.Element;
}

function normalizePath(raw: string): string {
  const cleaned = raw.replace(/^#/, "").trim();
  const stripped = cleaned.replace(/^\/+/, "");
  return stripped ? `/${stripped}` : "/";
}

function extractPathname(full: string): string {
  const noHash = full.split("#")[0];
  return noHash.split("?")[0] || "/";
}

function extractSearch(full: string): string {
  const noHash = full.split("#")[0];
  const qIdx = noHash.indexOf("?");
  return qIdx === -1 ? "" : noHash.slice(qIdx);
}

function readHashPath(): string {
  if (typeof window === "undefined") {
    return "/";
  }
  return normalizePath(window.location.hash || "/");
}

function readHistoryPath(): string {
  if (typeof window === "undefined") {
    return "/";
  }
  return normalizePath(
    `${window.location.pathname || "/"}${window.location.search || ""}${window.location.hash || ""}`,
  );
}

export function matchRoute(
  pattern: string,
  path: string,
): Record<string, string> | null {
  const cleanPath = extractPathname(normalizePath(path));
  const cleanPattern = pattern === "*" ? "*" : normalizePath(pattern);
  if (cleanPattern === "*") {
    return {};
  }
  const patParts = cleanPattern.split("/").filter(Boolean);
  const pathParts = cleanPath.split("/").filter(Boolean);
  if (patParts.length !== pathParts.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let i = 0; i < patParts.length; i += 1) {
    const seg = patParts[i];
    if (seg.startsWith(":")) {
      try {
        params[seg.slice(1)] = decodeURIComponent(pathParts[i]);
      } catch {
        return null;
      }
    } else if (seg !== pathParts[i]) {
      // Browser locations encode Unicode and spaces. Decode once per segment
      // so an encoded slash never introduces a new path component.
      try {
        if (decodeURIComponent(seg) !== decodeURIComponent(pathParts[i])) return null;
      } catch {
        return null;
      }
    }
  }
  return params;
}

export function createRouter(options?: {
  mode?: RouterMode;
  initialPath?: string;
}): RouterInstance {
  const defaultMode = options?.mode ?? "hash";
  const suspendedPaths = new Map<RouterMode, string>();
  const mounts: { mode: RouterMode }[] = [];
  const activeMode = () => mounts.at(-1)?.mode ?? defaultMode;
  const hasInitialPath = options?.initialPath !== undefined;
  const initial = hasInitialPath
    ? normalizePath(options!.initialPath!)
    : defaultMode === "hash"
      ? readHashPath()
      : defaultMode === "history"
        ? readHistoryPath()
        : "/";

  const routeSignal = signal<string>(initial);
  const pathname = computed(() => extractPathname(routeSignal.get()));
  const search = computed(() => extractSearch(routeSignal.get()));

  function navigate(path: string, navOpts?: NavigateOptions): void {
    const next = normalizePath(path);
    const mode = navOpts?.mode ?? activeMode();
    if (mode === "hash" && typeof window !== "undefined") {
      const targetHash = `#${next}`;
      if (window.location.hash !== targetHash) {
        if (navOpts?.replace) {
          window.history.replaceState(null, "", targetHash);
        } else {
          window.location.hash = targetHash;
        }
      }
      // Read back browser-encoded hash so hashchange won't trigger a duplicate mount.
      routeSignal.set(readHashPath());
      return;
    }
    if (mode === "history" && typeof window !== "undefined") {
      const cur = readHistoryPath();
      if (next !== cur) {
        if (navOpts?.replace) {
          window.history.replaceState(null, "", next);
        } else {
          window.history.pushState(null, "", next);
        }
      }
      routeSignal.set(readHistoryPath());
      return;
    }
    routeSignal.set(next);
  }

  function Router(props: RouterProps, ctx: Context): JSX.Element {
    const mode = props.mode ?? defaultMode;
    const previous = activeMode();
    if (mode !== previous) suspendedPaths.set(previous, routeSignal.peek());
    const registration = { mode };
    mounts.push(registration);
    ctx.defer(() => {
      const index = mounts.indexOf(registration);
      mounts.splice(index, 1);
      if (index === mounts.length && activeMode() !== mode) {
        // Restore the suspended route even if rendering this override failed.
        routeSignal.set(suspendedPaths.get(activeMode()) ?? initial);
      }
    });

    if (mode === "hash" && typeof window !== "undefined") {
      if (!hasInitialPath) {
        routeSignal.set(readHashPath());
      }
      const onHashChange = () => {
        if (activeMode() === mode) routeSignal.set(readHashPath());
      };
      window.addEventListener("hashchange", onHashChange);
      ctx.defer(() => window.removeEventListener("hashchange", onHashChange));
    } else if (mode === "history" && typeof window !== "undefined") {
      if (!hasInitialPath) {
        routeSignal.set(readHistoryPath());
      }
      const onPopState = () => {
        if (activeMode() === mode) routeSignal.set(readHistoryPath());
      };
      window.addEventListener("popstate", onPopState);
      ctx.defer(() => window.removeEventListener("popstate", onPopState));
    }

    return jsx("div", {
      "data-router": mode,
      children: () => {
        // Subscribe to pathname only so query/hash updates do not remount the active route.
        const path = pathname.get();
        for (let i = 0; i < props.routes.length; i += 1) {
          const route = props.routes[i];
          const params = matchRoute(route.path, path);
          if (params !== null) {
            return jsx(route.component, { params });
          }
        }
        return props.fallback ? jsx(props.fallback, { path }) : null;
      },
    });
  }

  return {
    currentRoute: routeSignal,
    pathname,
    search,
    navigate,
    Router,
  };
}

let _defaultRouter: RouterInstance | null = null;

function getDefaultRouter(): RouterInstance {
  if (_defaultRouter === null) {
    _defaultRouter = createRouter({ mode: "hash" });
  }
  return _defaultRouter;
}

export const currentRoute: ReadonlySignal<string> = {
  __isSignal: true,
  get: () => getDefaultRouter().currentRoute.get(),
  peek: () => getDefaultRouter().currentRoute.peek(),
};

export function navigate(path: string, options?: NavigateOptions): void {
  getDefaultRouter().navigate(path, options);
}

export function Router(props: RouterProps, ctx: Context): JSX.Element {
  return getDefaultRouter().Router(props, ctx);
}
