import type { Metadata } from "next";
import EditorPage from "@/components/editorPage";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Stat Tracker",
  "Record PUBG Mobile and BGMI match results — placement, eliminations and damage — and compare every match against your saved averages.",
  "/stats",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="Stat Tracker" path="/stats" />
      <EditorPage kind={1} />
    </>
  );
}
