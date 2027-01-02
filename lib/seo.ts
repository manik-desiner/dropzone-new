import type { Metadata } from "next";

// Metadata for a public page: its own title, description, canonical URL and
// Open Graph / Twitter card. Without this the page would inherit the home
// page's Open Graph URL and title when shared. `title` is the short page
// name shown in the browser tab ("Maps" -> "Maps · Dropzone").
export function pageMetadata(
  title: string,
  description: string,
  path: string,
): Metadata {
  const fullTitle = `${title} · Dropzone`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "Dropzone",
      title: fullTitle,
      description,
      url: path,
      locale: "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
    },
  };
}
