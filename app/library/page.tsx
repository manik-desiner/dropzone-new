import type { Metadata } from "next";
import { redirect } from "next/navigation";
import LibraryPage from "@/components/libraryPage";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My Library",
  description: "Your saved plans, match stats, replay notes and team posts.",
  robots: { index: false, follow: true },
};

// Protected: guests are sent to /login and come back here afterwards.
export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Flibrary");
  return <LibraryPage />;
}
