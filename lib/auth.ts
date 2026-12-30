import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db'

// Server only: the session secret, database connection and trusted-origin
// logic here must never be bundled into browser code. If this module were
// ever imported from a client component, fail loudly at runtime instead of
// shipping anything.
if (typeof window !== 'undefined') {
  throw new Error('lib/auth.ts is server-only')
}

// Where this app is reachable. The preview host is served both by `next dev`
// and by a production build (`next start`), so it has to be trusted in both.
const base =
  process.env.BETTER_AUTH_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : process.env.V0_RUNTIME_URL)

const previewHost = process.env.FREECODE_PREVIEW_HOST
const origins = [
  'http://localhost:3000',
  ...(previewHost
    ? [`https://${previewHost}`, `http://${previewHost}:3000`]
    : []),
  ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
  ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
  ...(process.env.V0_BUILD_URL ? [process.env.V0_BUILD_URL] : []),
  ...(process.env.V0_SANDBOX_URL ? [process.env.V0_SANDBOX_URL] : []),
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
  ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
    : []),
]

export const auth = betterAuth({
  database: pool,
  baseURL: base,
  // Tighter than the library defaults (100 tries / 10s in production):
  // password guessing gets a handful of attempts per window, not hundreds.
  // The limit counts per IP by default, which is the usual case here.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 20,
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    // Server-side password policy (the form also checks length, but the
    // server is the authority — an API caller cannot bypass this).
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  // Profile-picture guard: the UI already shrinks uploads to a 256px JPEG
  // and sends only that. Better Auth's built-in `image` field accepts any
  // string, so wrap the update-user endpoint (below, where the route
  // handlers are built in app/api/auth) to refuse anything that is not a
  // small raster data URL — a crafted request must not be able to store a
  // huge blob or an SVG (which can carry script) as someone's avatar.
  trustedOrigins: origins,
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 1 day
  },
  // The Freecode preview panel embeds the app in an iframe on freecode.sh, so
  // over HTTPS the session cookie has to be allowed in that cross-site frame.
  // Plain-http local development keeps the browser default (Lax) instead.
  ...(base?.startsWith('https://')
    ? {
        advanced: {
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        },
      }
    : {}),
})
