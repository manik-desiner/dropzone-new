import type { Metadata } from "next";
import EditorPage from "@/components/editorPage";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Replay Review",
  "Review PUBG Mobile and BGMI gameplay clips frame by frame: pause on a decision, draw on the video and add timed notes on what to change next match.",
  "/replay",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="Replay Review" path="/replay" />
      <EditorPage kind={2} />
    </>
  );
}
