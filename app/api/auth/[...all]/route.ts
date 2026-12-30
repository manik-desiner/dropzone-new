import { auth } from '@/lib/auth'
import { toNextJsHandler } from 'better-auth/next-js'

const handler = toNextJsHandler(auth)

// Avatar guard (see lib/auth.ts): only a small raster image the browser
// produced may be stored as a profile picture. Anything else on an
// update-user request is refused before Better Auth sees it, so a crafted
// request cannot store a huge blob or an SVG (which can carry script).
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
const AVATAR_MAX = 120_000

async function guarded(req: Request): Promise<Response> {
  if (req.method === "POST" && new URL(req.url).pathname.endsWith("/update-user")) {
    try {
      const body = (await req.clone().json()) as { image?: unknown }
      const image = body?.image
      if (
        image !== undefined &&
        image !== null &&
        (typeof image !== "string" ||
          image.length > AVATAR_MAX ||
          !AVATAR_RE.test(image))
      ) {
        return Response.json(
          { message: "Profile picture must be a small JPG, PNG or WebP image.", code: "BAD_IMAGE" },
          { status: 400 },
        )
      }
    } catch {
      // Not JSON or no body: let the auth handler answer as usual.
    }
  }
  return handler.POST(req)
}

export const GET = (req: Request) => handler.GET(req)
export const POST = guarded
