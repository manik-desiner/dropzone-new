import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/siteUrl";

// Served at /robots.txt. Everything public may be crawled, and the sitemap
// hint helps Google (re)crawl the page and pick up the favicon/site name.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
