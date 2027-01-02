import { siteUrl } from "@/lib/siteUrl";

// Served at /llms.txt — a plain-Markdown summary of the site for AI
// assistants and crawlers that support the llms.txt convention
// (https://llmstxt.org). Generated so the links use the live site address.
export const dynamic = "force-static";

export function GET() {
  const base = siteUrl();
  const body = `# Dropzone

> Dropzone is a free browser-based training hub for PUBG Mobile and BGMI players: plan squad rotations on a map, track match results, review gameplay clips and coordinate with a squad.

Dropzone is a web app made of separate pages: a home page with the tools, a maps page, and one page per tool. Everything runs in the browser; an account is only needed to save work to the cloud and to use squad features. Creating an account requires being 18 or older.

## Tools

- [Map Planner](${base}/planner): draw dropzones, routes, arrows, polygons, circles and freehand marks on the game maps (for example Erangel), place knowledge markers (vehicles, boats, buildings, compounds) and export the plan as an image.
- [Maps](${base}/maps): the maps in the rotation with their vehicle spawns, buildings and compounds; each map opens directly in the Map Planner.
- [Stat Tracker](${base}/stats): record match results such as rank, kills and damage to spot patterns over time.
- [Replay Review](${base}/replay): break down gameplay clips with timed notes.
- [Team Discussion](${base}/team): create a squad team with an invite code, chat with teammates and plan together; the team leader draws on a shared Squad Planner that updates live for all members, with squad voice chat.

## Account and data

- Work can be saved to a personal library (${base}/library) and reopened on any device after logging in.
- Squad planning data is shared only with members of the same team; only the team leader can edit the shared map.
- Signup is restricted to people aged 18 or older.

## Links

- [Home](${base}/)
- [How it works](${base}/guide)
- [About](${base}/about)
- [Terms & Conditions](${base}/terms)
- [Privacy Policy](${base}/privacy)
- [Sitemap](${base}/sitemap.xml)
`;
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
}
