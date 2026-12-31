// Section-level analytics for Dropzone. The app is a single page whose
// sections (Map Planner, Stats, Replay Review, Team Discussion, Squad
// Planner...) are switched in React state without changing the URL, so a
// plain GA4 page view would only ever show "/". Each time the player opens
// a different section we send a virtual page_view through the same Google
// tag (GTM container -> GA4 Google tag G-C5VTERPYDW), so Google Analytics
// reports show which tools are used.
//
// gtag() only queues commands on window.dataLayer; the Google tag loaded by
// app/layout.tsx picks them up. If the tag is blocked (ad blocker) this is
// a harmless no-op, and nothing is sent when analytics has not loaded.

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

// Send a virtual page view for the section the player just opened. Only
// called for section *changes* (the first screen is already counted by the
// Google tag's own page_view when the page loads), so nothing is counted
// twice and the landing page is never missed if the tag loads late.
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
