import type { Metadata } from "next";
import { TermsPage } from "@/components/infoPages";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Terms & Conditions",
  "The rules for using Dropzone, including accounts, content and squad features.",
  "/terms",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="Terms & Conditions" path="/terms" />
      <TermsPage />
    </>
  );
}
