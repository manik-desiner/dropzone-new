import type { Metadata } from "next";
import Guide from "@/components/guide";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "How it works",
  "How Dropzone's Map Planner, Team Discussion, Replay Review and Stat Tracker work, and what you can try free as a guest.",
  "/guide",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="How it works" path="/guide" />
      <Guide />
    </>
  );
}
