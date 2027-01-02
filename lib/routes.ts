import { names } from "./work";

// URL for each saved-work kind (the ids in lib/work.ts): Map Planner,
// Stat Tracker, Replay Review, Team Discussion.
export const KIND_ROUTES = ["/planner", "/stats", "/replay", "/team"] as const;

export function routeForKind(kind: number): string {
  return KIND_ROUTES[kind] ?? "/planner";
}

// Where the tool cards on the home page / footer point.
export const TOOL_LINKS = KIND_ROUTES.map((href, i) => ({
  href,
  name: names[i],
}));

// Sanitise a ?next= value after login: only same-site paths, never another
// site (//evil.com) and never the auth pages themselves (no redirect loop).
export function safeNext(raw: string | null | undefined): string {
  if (
    !raw ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    raw.startsWith("/\\")
  ) {
    return "/";
  }
  if (
    raw === "/login" ||
    raw === "/signup" ||
    raw.startsWith("/login?") ||
    raw.startsWith("/signup?") ||
    raw.startsWith("/login/") ||
    raw.startsWith("/signup/")
  ) {
    return "/";
  }
  return raw;
}
