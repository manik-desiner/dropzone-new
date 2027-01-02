import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthPage from "@/components/authPage";
import { currentUser } from "@/lib/session";
import { safeNext } from "@/lib/routes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Log in",
  description:
    "Log in to Dropzone to save plans, stats and replays and to use squad chat, voice and the shared Squad Planner.",
  robots: { index: false, follow: true },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  // Already signed in: no need to show the form again.
  if (await currentUser()) redirect(next);
  return <AuthPage mode="login" />;
}
