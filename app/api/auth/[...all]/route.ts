import { auth } from '@/lib/auth'
import { toNextJsHandler } from 'better-auth/next-js'

const handler = toNextJsHandler(auth)

// Avatar guard (see lib/auth.ts): only a small raster image the browser
// produced may be stored as a profile picture. Anything else on an
// update-user request is refused before Better Auth sees it, so a crafted
// request cannot store a huge blob or an SVG (which can carry script).
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
const AVATAR_MAX = 120_000

const AGE_ERROR = {
  message: "You must be 18 or older to create an account.",
  code: "AGE_REQUIRED",
}

async function guarded(req: Request): Promise<Response> {
  const pathname = new URL(req.url).pathname
  // Age gate (signup): the Create account form asks "Are you 18 or older?"
  // and sends isAdult: true only for a "yes". Anything else — including a
  // direct API call that skips the form — is refused before Better Auth can
  // create the account. The flag is dropped before the request is forwarded
  // (it is not a stored user field).
  if (req.method === "POST" && pathname.endsWith("/sign-up/email")) {
    let body: Record<string, unknown>
    try {
      const parsed = await req.clone().json()
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return Response.json(AGE_ERROR, { status: 400 })
      body = parsed as Record<string, unknown>
    } catch {
      return Response.json(AGE_ERROR, { status: 400 })
    }
    if (body.isAdult !== true)
      return Response.json(AGE_ERROR, { status: 400 })
    delete body.isAdult
    const headers = new Headers(req.headers)
    headers.delete("content-length")
    return handler.POST(
      new Request(req.url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    )
  }
  if (req.method === "POST" && pathname.endsWith("/update-user")) {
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
