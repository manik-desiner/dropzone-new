import Home from "@/components/home";

// Home ("/"): hero and the tool cards. The tool screens live on their own
// routes (/planner, /stats, /replay, /team — see components/editorPage.tsx).
// Rendered fresh on every request so a browser or proxy never keeps an old
// copy (and its old stylesheet/script URLs) after a new version is built.
export const dynamic = "force-dynamic";

export default function Page() {
  return <Home />;
}
