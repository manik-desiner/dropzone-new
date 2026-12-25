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
          ...(preview
            ? [
                {
                  key: "Content-Security-Policy",
                  value:
                    "frame-ancestors 'self' https://freecode.sh https://*.freecode.sh",
                },
              ]
            : [{ key: "X-Frame-Options", value: "SAMEORIGIN" }]),
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
