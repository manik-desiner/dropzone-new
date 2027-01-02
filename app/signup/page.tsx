import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthPage from "@/components/authPage";
import { currentUser } from "@/lib/session";
import { safeNext } from "@/lib/routes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create account",
  description:
    "Create a free Dropzone account to save your plans, stats and replays on any device and plan together with your squad. 18+ only.",
  robots: { index: false, follow: true },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  if (await currentUser()) redirect(next);
  return <AuthPage mode="signup" />;
}
