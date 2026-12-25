import { z } from "zod";
export const names = [
  "Map Planner",
  "Stat Tracker",
  "Replay Review",
  "Team Discussion",
];
export const maps = ["Erangel", "Miramar", "Rondo", "Sanhok", "Vikendi"] as const;
export function mapImage(map: string) {
  return `/maps/${(maps as readonly string[]).includes(map) ? map : maps[0]}.webp`.toLowerCase();
}
const pt = z.tuple([z.number().min(0).max(1024), z.number().min(0).max(1024)]);
export const colors = [
  "#8b5cf6",
  "#ef4444",
  "#fb923c",
  "#facc15",
  "#34d399",
  "#22d3ee",
  "#3b82f6",
  "#e879f9",
  "#ffffff",
];
export const markKinds = ["drop", "rotation", "enemy", "mate", "airdrop"] as const;
export const markLabel: Record<string, string> = {
  drop: "D",
  rotation: "R",
  enemy: "E",
  mate: "M",
  airdrop: "A",
};
// Offered in the Knowledge tools (same kinds as PIVAGA's Show/Hide list).
export const knowledgeKinds = [
  "Vehicle",
  "Boat",
  "Garage",
  "Hovercraft",
  "Recall",
  "Cluster",
  "Compound",
  "Building",
] as const;
export type ShapeType =
  | "route"
  | "pencil"
  | "line"
  | "poly"
  | "rect"
  | "circle"
  | "arrow"
  | "flight"
  | "text"
  | "mark";
export const shape = z.object({
  id: z.string().min(1).max(40),
  t: z.enum([
    "route",
    "pencil",
    "line",
    "poly",
    "rect",
    "circle",
    "arrow",
    "flight",
    "text",
    "mark",
  ]),
  pts: z.array(pt).max(5000).optional(),
  at: pt.optional(),
  b: pt.optional(),
  r: z.number().min(0).max(1024).optional(),
  text: z.string().max(80).optional(),
  color: z.string().max(20),
  kind: z.string().max(20).optional(),
});
export type Shape = z.infer<typeof shape>;
export const spot = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum([
    "Vehicle",
    "Boat",
    "Garage",
    "Hovercraft",
    "Recall",
    "Cluster",
    "Compound",
    "Building",
  ]),
  at: pt,
});
export type Spot = z.infer<typeof spot>;
// Per-plan edits to the built-in map knowledge (the shared data set shown in
// the Knowledge tab): built-in marker ids switched off (Erase / Delete
// knowledge) and built-in markers moved to a new spot (Modify knowledge).
// Ids of built-in markers start with "~". Kept optional so older plans and
// plans without edits stay valid.
export const knowEdits = z
  .object({
    off: z.array(z.string().min(1).max(24)).max(8000).optional(),
    at: z.record(z.string().max(24), pt).optional(),
  })
  .strict();
export const zone = z.object({
  n: z.number().int().min(1).max(8),
  at: pt,
  r: z.number().min(0).max(1024),
  on: z.boolean(),
});
export type Zone = z.infer<typeof zone>;
// Zone tool: up to 8 nested circles stored outermost first. An inner circle
// must always stay completely inside the circle just outside it, so the radii
// shrink from the first ring to the last and each centre sits within
// `parent.r - child.r` of its parent's centre.
export const ZONE_RINGS = 8;
export const ring = z.object({
  at: pt,
  r: z.number().min(1).max(1024),
  // false = hidden (switched off in the Zones list); missing means shown.
  on: z.boolean().optional(),
});
export type Ring = z.infer<typeof ring>;
// Largest distance allowed between a circle's centre and its outer
// neighbour's centre.
export function ringRoom(parent: Ring, child: Ring): number {
  return Math.max(0, parent.r - child.r);
}
// The starting set of 8 nested circles centred around `at` (map units). Each
// circle is 0.6x the size of the one around it, which leaves a wide gap: an
// inner circle can roll freely inside its parent over a distance of
// parent.r - child.r (see ringRoom), like a ball inside a bigger ring. They
// lean toward one side so the set looks like the spiral in the reference.
export function zoneRings(at: [number, number] = [512, 512]): Ring[] {
  const q = 0.6, // each circle's radius relative to the one around it
    R = 300, // outer circle radius (map units)
    lean = 0.3, // resting offset toward the side, as a share of each gap
    out: Ring[] = [];
  let r = R,
    cy = at[0],
    cx = at[1];
  for (let i = 0; i < ZONE_RINGS; i++) {
    out.push({ at: [cy, cx], r, on: true });
    const nr = r * q;
    // Shift the next (smaller) circle a little to the left inside this one.
    cx -= lean * (r - nr);
    r = nr;
  }
  return out;
}
// The first version of the default set was packed tightly (0.74x each), so
// inner circles had almost no room to move. An untouched copy of that set is
// upgraded to the roomier one when a plan is loaded; circles the user has
// moved are left exactly as they are.
function isOldDefault(rs: Ring[]): boolean {
  if (rs.length !== ZONE_RINGS) return false;
  const q = 0.74,
    R = 280;
  return rs.every((r, i) => {
    const f = Math.pow(q, i);
    return (
      Math.abs(r.r - R * f) < 0.01 &&
      Math.abs(r.at[0] - 512) < 0.01 &&
      Math.abs(r.at[1] - (512 - 140 * (1 - f))) < 0.01
    );
  });
}
export const schema = z
  .object({
    kind: z.number().int().min(0).max(3),
    title: z.string().trim().min(1).max(80),
    notes: z.string().max(5000),
    points: z.array(pt).max(5000),
    shapes: z.array(shape).max(2000),
    knowledge: z.array(spot).max(2000),
    knowEdits: knowEdits.optional(),
    zones: z.array(zone).max(8),
    rings: z.array(ring).max(ZONE_RINGS).default([]),
    map: z.string().max(60),
    rank: z.number().int().min(1).max(100),
    kills: z.number().int().min(0).max(99),
    damage: z.number().int().min(0).max(99999),
    file: z.string().max(255),
    // Replay Review: YouTube / Kick link (live stream or normal video).
    link: z.string().max(500).default(""),
  })
  .strict();
export type Work = z.infer<typeof schema>;
export type Entry = { id: string; data: Work; updated: Date };
export const uid = () => Math.random().toString(36).slice(2, 10);
export function fresh(kind: number): Work {
  return {
    kind,
    title: "",
    notes: "",
    points: [],
    shapes: [],
    knowledge: [],
    zones: [],
    rings: [],
    map: "Erangel",
    rank: 1,
    kills: 0,
    damage: 0,
    file: "",
    link: "",
  };
}
// Older saved plans stored a single numbered route in `points`; keep them working.
export function load(w: Work): Work {
  const base = { ...fresh(w.kind), ...w };
  base.shapes = w.shapes ?? [];
  base.knowledge = w.knowledge ?? [];
  if (!base.knowEdits) delete base.knowEdits;
  // older plans stored concentric rings (a number); those are dropped
  if (!Array.isArray(base.zones)) base.zones = [];
  if (!Array.isArray(base.rings)) base.rings = [];
  else if (isOldDefault(base.rings)) base.rings = zoneRings([512, 512]);
  if (!base.shapes.length && w.points?.length)
    base.shapes = [
      { id: uid(), t: "route", pts: w.points, color: "#ffbd22" },
    ];
  base.points = [];
  return base;
}
// Drop shapes that would not survive validation (e.g. a polygon with < 3 points).
export function tidy(w: Work): Work {
  return {
    ...w,
    shapes: w.shapes.filter(
      (s) =>
        (s.t !== "line" && s.t !== "arrow") || (s.pts?.length ?? 0) >= 2,
    ),
  };
}
