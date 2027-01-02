import type { Metadata } from "next";
import { AboutPage } from "@/components/infoPages";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "About",
  "Dropzone is a free training hub for PUBG Mobile and BGMI squads: plan rotations, track stats, review clips and plan together. Independent fan project.",
  "/about",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="About" path="/about" />
      <AboutPage />
    </>
  );
}
