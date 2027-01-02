import type { Metadata } from "next";
import { PrivacyPage } from "@/components/infoPages";
import { Breadcrumbs } from "@/components/jsonld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata(
  "Privacy Policy",
  "What Dropzone stores, why, and the choices you have over your data.",
  "/privacy",
);

export default function Page() {
  return (
    <>
      <Breadcrumbs name="Privacy Policy" path="/privacy" />
      <PrivacyPage />
    </>
  );
}
