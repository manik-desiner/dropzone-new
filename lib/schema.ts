// JSON-LD structured data for the home page, rendered as a single @graph so
// the entries can reference each other by @id (Organization <- WebSite /
// SoftwareApplication). Kept in one place so the types stay easy to audit.
//
// `base` is the site origin without a trailing slash (from siteUrl()).
export function siteSchema(base: string) {
  const home = `${base}/`;
  const org = `${base}/#organization`;
  const site = `${base}/#website`;
  const app = `${base}/#app`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": org,
        name: "Dropzone",
        url: home,
        // 128x128 badge (public/logo.webp); Google wants >= 112x112.
        logo: {
          "@type": "ImageObject",
          url: `${base}/logo.webp`,
          width: 128,
          height: 128,
        },
      },
      {
        "@type": "WebSite",
        "@id": site,
        name: "Dropzone",
        alternateName: "Dropzone | PUBG Mobile & BGMI Training Hub",
        url: home,
        description:
          "Free PUBG Mobile & BGMI training hub: Map Planner, map analysis and stats, Replay Review and Team Discussion for squads.",
        inLanguage: "en",
        publisher: { "@id": org },
      },
      {
        "@type": "SoftwareApplication",
        "@id": app,
        name: "Dropzone",
        url: home,
        description:
          "Plan drops and squad rotations on the map, analyse match stats, review Replay clips and talk strategy with your team.",
        applicationCategory: "GameApplication",
        applicationSubCategory: "Training tool",
        operatingSystem: "Web",
        browserRequirements: "Requires JavaScript and a modern web browser.",
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        featureList: [
          "Map Planner",
          "Map analysis and stats",
          "Replay Review",
          "Team Discussion",
          "Squad chat",
        ],
        image: `${base}/logo.webp`,
        publisher: { "@id": org },
      },
    ],
  };
}

// BreadcrumbList for one page: Home first, then the current page. Rendered
// per page (see components/jsonld.tsx) because each route has its own trail.
export function breadcrumbSchema(
  base: string,
  items: { name: string; path: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${base}${it.path === "/" ? "/" : it.path}`,
    })),
  };
}
