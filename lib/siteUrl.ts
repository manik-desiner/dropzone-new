// The public address of the site, used for share previews (Open Graph /
// Twitter card image URLs must be absolute) and the sitemap. Set
// NEXT_PUBLIC_SITE_URL to your custom domain to override; otherwise the
// auth base URL or Vercel's production address is used.
export function siteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "http://localhost:3000");
  return raw.replace(/\/+$/, "");
}
