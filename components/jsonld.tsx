import { siteUrl } from "@/lib/siteUrl";
import { breadcrumbSchema } from "@/lib/schema";

// Breadcrumb structured data for a public page: Home > current page.
// Server-safe (no hooks), so page server components can render it directly.
export function Breadcrumbs({ name, path }: { name: string; path: string }) {
  const json = breadcrumbSchema(siteUrl(), [
    { name: "Home", path: "/" },
    { name, path },
  ]);
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(json) }}
    />
  );
}
