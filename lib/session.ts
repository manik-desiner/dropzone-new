import { auth } from "@/lib/auth";
import { headers } from "next/headers";

// Server-only: the signed-in user for the current request, or null. Used by
// protected pages (redirect guests) and by /login & /signup (redirect
// players who are already signed in).
export async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}
