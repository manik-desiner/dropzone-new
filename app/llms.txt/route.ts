import { siteUrl } from "@/lib/siteUrl";

// Served at /llms.txt — a plain-Markdown summary of the site for AI
// assistants and crawlers that support the llms.txt convention
// (https://llmstxt.org). Generated so the links use the live site address.
export const dynamic = "force-static";

export function GET() {
  const base = siteUrl();
  const body = `# Dropzone

> Dropzone is a free browser-based training hub for PUBG Mobile and BGMI players: plan squad rotations on a map, track match results, review gameplay clips and coordinate with a squad.

Dropzone is a single-page web app. Everything runs in the browser; an account is only needed to save work to the cloud and to use squad features. Creating an account requires being 18 or older.

## Tools

- [Map Planner](${base}/): draw dropzones, routes, arrows, polygons, circles and freehand marks on the game maps (for example Erangel), place knowledge markers (vehicles, boats, buildings, compounds) and export the plan as an image.
- [Stats Tracker](${base}/): record match results such as rank, kills and damage to spot patterns over time.
- [Replay Review](${base}/): break down gameplay clips with timed notes.
- [Team Discussion](${base}/): create a squad team with an invite code, chat with teammates and plan together; the team leader draws on a shared Squad Planner that updates live for all members, with squad voice chat.

## Account and data

- Work can be saved to a personal library and reopened on any device after logging in.
- Squad planning data is shared only with members of the same team; only the team leader can edit the shared map.
- Signup is restricted to people aged 18 or older.

## Links

- [Home](${base}/)
- [Sitemap](${base}/sitemap.xml)
`;
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
}
