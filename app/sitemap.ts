import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/siteUrl";

// Served at /sitemap.xml by Next.js. Each public page has its own URL;
// /login, /signup, /library and /profile are left out on purpose (they are
// either auth forms or private to the signed-in player).
const PAGES: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/planner", priority: 0.9 },
  { path: "/maps", priority: 0.8 },
  { path: "/team", priority: 0.7 },
  { path: "/replay", priority: 0.7 },
  { path: "/stats", priority: 0.7 },
  { path: "/guide", priority: 0.5 },
  { path: "/about", priority: 0.3 },
  { path: "/terms", priority: 0.2 },
  { path: "/privacy", priority: 0.2 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const now = new Date();
  return PAGES.map(({ path, priority }) => ({
    url: path === "/" ? `${base}/` : `${base}${path}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority,
  }));
}
