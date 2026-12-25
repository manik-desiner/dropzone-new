import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db'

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
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
  },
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
