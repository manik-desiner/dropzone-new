import Hub from "@/components/hub";
// The hub is a single-screen app whose header tabs switch views in the browser.
// Render the HTML fresh on every request so a browser or proxy never keeps an
// old copy (and its old stylesheet/script URLs) after a new version is built.
export const dynamic = "force-dynamic";
export default function Page() {
  return <Hub />;
}
