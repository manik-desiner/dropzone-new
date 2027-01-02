import type { Metadata } from "next";
import MapsPage from "@/components/mapsPage";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Maps",
  "PUBG Mobile and BGMI maps — Erangel, Miramar, Rondo, Sanhok and Vikendi — with vehicle spawns, buildings and compounds, and one-tap opening in the Map Planner.",
  "/maps",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="Maps" path="/maps" />
      <MapsPage />
    </>
  );
}
