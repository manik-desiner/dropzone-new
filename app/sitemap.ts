import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/siteUrl";

// Served at /sitemap.xml by Next.js. Dropzone is a single-page hub (Map
// Planner, Stats, Replay Review and Team Discussion all live under "/"),
// so "/" is the only public page to list.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    {
      url: `${base}/`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
