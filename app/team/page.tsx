import type { Metadata } from "next";
import EditorPage from "@/components/editorPage";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Team Discussion",
  "Create a squad with a team code, chat with teammates, talk over squad voice and start one shared Squad Planner on a live map.",
  "/team",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="Team Discussion" path="/team" />
      <EditorPage kind={3} />
    </>
  );
}
