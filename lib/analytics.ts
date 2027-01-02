// Legacy section-level analytics for Dropzone.
//
// The app used to be a single page whose sections were switched in React
// state without changing the URL, so it sent virtual page views from here.
// Every screen now has its own URL (/planner, /stats, /replay, /team, ...)
// and the GTM container's GA4 page_view tag already counts client-side
// navigations (it listens for history changes), so the app no longer calls
// trackSection() — doing so would count every page twice.
//
// Kept only so older imports keep type-checking; nothing calls it.

type GtagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

// Human names for the in-app views, used as the GA4 page title and as the
// virtual path (/#map-planner, /#stats ...). Unknown views fall back to the
// raw view id.
export function sectionSlug(view: string, kind?: number): string {
  if (view === "Editor") {
    if (kind === 0) return "map-planner";
    if (kind === 1) return "stats";
    if (kind === 2) return "replay-review";
    if (kind === 3) return "team-discussion";
    return "editor";
  }
  switch (view) {
    case "Home":
      return "home";
    case "Tools":
      return "tools";
    case "Guide":
      return "guide";
    case "Squad":
      return "squad-planner";
    case "Saved":
      return "my-library";
    case "Profile":
      return "profile";
    default:
      return view.toLowerCase().replace(/\s+/g, "-");
  }
}

const TITLES: Record<string, string> = {
  home: "Home",
  tools: "All tools",
  guide: "Guide",
  "map-planner": "Map Planner",
  stats: "Stats Tracker",
  "replay-review": "Replay Review",
  "team-discussion": "Team Discussion",
  "squad-planner": "Squad Planner",
  "my-library": "My Library",
  profile: "Profile",
  about: "About",
  terms: "Terms",
  privacy: "Privacy",
  editor: "Editor",
};

// Send a virtual page view for the section the player just opened. Unused
// on the multi-page app — see the note at the top of this file.
export function trackSection(view: string, kind?: number) {
  if (typeof window === "undefined") return;
  const w = window as GtagWindow;
  if (typeof w.gtag !== "function") return;
  const slug = sectionSlug(view, kind);
  const label = TITLES[slug] ?? view;
  w.gtag("event", "page_view", {
    page_title: `Dropzone · ${label}`,
    page_location: `${window.location.origin}/#${slug}`,
    page_path: `/#${slug}`,
  });
}
