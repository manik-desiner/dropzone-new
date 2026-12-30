/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  // Dev mode blocks /_next/* assets from non-localhost origins. Allow the
  // Freecode preview hostname (and v0 preview hostnames when present).
  allowedDevOrigins: [
    ...(process.env.FREECODE_PREVIEW_HOST
      ? [process.env.FREECODE_PREVIEW_HOST]
      : []),
    ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
  ],
  async headers() {
    // The Freecode preview panel embeds the app in an iframe on freecode.sh,
    // so X-Frame-Options: SAMEORIGIN would leave the panel blank. In
    // development/preview only allow those ancestors instead.
    const preview = Boolean(process.env.FREECODE_PREVIEW_HOST);
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          // Framing: the preview panel embeds the app, so there allow only
          // Freecode ancestors. Everywhere else the app is its own origin.
          ...(preview
            ? [
                {
                  key: "Content-Security-Policy",
                  value:
                    "frame-ancestors 'self' https://freecode.sh https://*.freecode.sh",
                },
              ]
            : [{ key: "X-Frame-Options", value: "SAMEORIGIN" }]),
          // Production XSS backstop: if injected markup ever slipped into a
          // page, this stops it from loading scripts, plugins or frames
          // from anywhere but the app itself and the places it already
          // uses (map tiles are same-origin; video embeds are YouTube/Kick
          // iframes, listed explicitly). 'unsafe-inline' is needed by
          // Next's boot script and the Leaflet icon HTML the planner draws.
          ...(preview
            ? []
            : [
                {
                  key: "Content-Security-Policy",
                  value: [
                    "default-src 'self'",
                    "script-src 'self' 'unsafe-inline'",
                    "style-src 'self' 'unsafe-inline'",
                    "img-src 'self' data: blob:",
                    "font-src 'self' data:",
                    "connect-src 'self'",
                    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://kick.com",
                    "media-src 'self' blob:",
                    "object-src 'none'",
                    "base-uri 'self'",
                    "form-action 'self'",
                  ].join("; "),
                },
              ]),
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
