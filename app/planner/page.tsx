import type { Metadata } from "next";
import EditorPage from "@/components/editorPage";
import SquadPage from "@/components/squadPage";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Map Planner",
  "Plan drops, rotation routes, zones and squad markers on Erangel, Miramar, Rondo, Sanhok and Vikendi, then save the plan or export it as an image. Free, no download needed.",
  "/planner",
);

// /planner: the personal Map Planner. /planner?squad=1 is the shared Squad
// Planner opened from Team Discussion's "Start planning".
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const squad = sp.squad === "1";
  return (
    <>
      {!squad && <Breadcrumbs name="Map Planner" path="/planner" />}
      {squad ? <SquadPage /> : <EditorPage kind={0} />}
    </>
  );
}
