import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ProfilePage from "@/components/profilePage";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Profile",
  description: "Your Dropzone player profile, picture and saved-item counts.",
  robots: { index: false, follow: true },
};

// Protected: guests are sent to /login and come back here afterwards.
export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fprofile");
  return <ProfilePage />;
}
