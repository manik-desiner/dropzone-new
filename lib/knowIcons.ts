// Inline SVG badges for Knowledge markers on the map. Same icons as the
// lucide icons shown next to each kind in the tools panel: a car for Vehicle
// spawn spots, a boat/ship for Boat, a garage/house for Garage and a target
// for Recall. The strings are trusted constants (never user input).
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const CAR =
  '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>';
const SHIP =
  '<path d="M12 10.189V14"/><path d="M12 2v3"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-8.188-3.639a2 2 0 0 0-1.624 0L3 14a11.6 11.6 0 0 0 2.81 7.76"/><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>';
const HOUSE =
  '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';
const RECALL =
  '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>';
const BOX =
  '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>';
// Hovercraft: a fan-driven hull riding on water waves.
const HOVERCRAFT =
  '<path d="M3 14h16l-2.5 4h-9L3 14Z"/><circle cx="17" cy="7" r="3"/><path d="M14 9.5 11 12"/><path d="M2 21c1.5.7 3 .7 4.5 0s3-.7 4.5 0 3 .7 4.5 0 3-.7 4.5 0"/>';
// Cluster: three small buildings grouped together.
const CLUSTER =
  '<rect x="3" y="13" width="7" height="7" rx="1.5"/><rect x="14" y="13" width="7" height="7" rx="1.5"/><rect x="8.5" y="4" width="7" height="7" rx="1.5"/>';

export const knowSvg: Record<string, string> = {
  Vehicle: svg(CAR),
  Boat: svg(SHIP),
  Ship: svg(SHIP),
  Garage: svg(HOUSE),
  Hovercraft: svg(HOVERCRAFT),
  Recall: svg(RECALL),
  Cluster: svg(CLUSTER),
  Compound: svg(BOX),
  Building: svg(HOUSE),
};

// Strategy markers (Enemy, Teammate, Team Drop, AirDrop) drawn as symbols
// instead of letters: a head on a red badge for Enemy, two heads on a green
// badge for Teammate, a parachute for Team Drop and a parachute carrying a
// crate for AirDrop (those two use the colour picked for the drawing).
// Team Rotation keeps its "R" badge.
export type Glyph = { d: string[]; c: [number, number, number][] };
export const markGlyph: Record<string, { bg?: string; g: Glyph }> = {
  enemy: {
    bg: "#dc2626",
    g: { c: [[12, 8, 5]], d: ["M20 21a8 8 0 0 0-16 0"] },
  },
  mate: {
    bg: "#16a34a",
    g: { c: [[10, 8, 5]], d: ["M18 21a8 8 0 0 0-16 0", "M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"] },
  },
  drop: {
    // Parachute: scalloped canopy with a line down to the drop point.
    g: {
      c: [[12, 20.6, 1.3]],
      d: [
        "M3 11a9 9 0 0 1 18 0c0 1.5-1.1 2.5-2.5 2.5S16 12.5 16 11c0 1.5-1.8 2.5-4 2.5S8 12.5 8 11c0 1.5-1.1 2.5-2.5 2.5S3 12.5 3 11Z",
        "M12 13.5V20",
      ],
    },
  },
  airdrop: {
    // Airdrop: scalloped canopy carrying a supply crate.
    g: {
      c: [],
      d: [
        "M3 9a9 9 0 0 1 18 0c0 1.5-1.1 2.5-2.5 2.5S16 10.5 16 9c0 1.5-1.8 2.5-4 2.5S8 10.5 8 9c0 1.5-1.1 2.5-2.5 2.5S3 10.5 3 9Z",
        "M8 11.5v2.5",
        "M16 11.5v2.5",
        "M8.5 14h7a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z",
      ],
    },
  },
};

export const markSvg: Record<string, string> = Object.fromEntries(
  Object.entries(markGlyph).map(([k, v]) => [
    k,
    `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      v.g.d.map((d) => `<path d="${d}"/>`).join("") +
      v.g.c.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join("") +
      "</svg>",
  ]),
);
export const markBg: Record<string, string> = Object.fromEntries(
  Object.entries(markGlyph)
    .filter(([, v]) => v.bg)
    .map(([k, v]) => [k, v.bg!]),
);
