// Built-in map knowledge for the Map Planner's Knowledge tab: vehicle, boat,
// garage, hovercraft and recall spawn points, building locations, named
// compound areas and building clusters for each map. The data lives in
// /public/knowledge/<map>.json and is loaded the first time the planner
// opens. Positions use the planner's 0..1024 point coordinates, where y is
// Leaflet latitude: 0 at the BOTTOM of the map picture and 1024 at the top
// (so the on-screen row from the top of the picture is 1024 - y). The public
// source data covers 0..256 with its own y running down from the top, so the
// bundled files were made with x = lng * 4 and y = 1024 - lat * 4.
export type BuiltinKind =
  | "Vehicle"
  | "Boat"
  | "Garage"
  | "Hovercraft"
  | "Recall"
  | "Cluster"
  | "Compound"
  | "Building";

export type BuiltinMarker = {
  // Stable id of the marker inside its map's data set ("~v12", "~b340", ...).
  // The "~" prefix tells it apart from user-added markers. Per-plan edits
  // (moved / removed built-in markers) are stored against these ids.
  id: string;
  kind: BuiltinKind;
  at: [number, number];
  // Buildings: name and type ("Warehouse", "Squad house", ...).
  name?: string;
  type?: string;
  // Clusters: how many building locations are grouped in the badge.
  count?: number;
  // Compounds: zoom range from the data (1 = whole map .. 5 = closest).
  z?: [number, number];
  // Compounds: outline of the named area.
  poly?: [number, number][];
};

const FILES: Record<string, string> = {
  Erangel: "erangel",
  Miramar: "miramar",
  Rondo: "rondo",
  Sanhok: "sanhok",
  Vikendi: "vikendi",
};

type Raw = {
  v: [number, number, number][];
  b: [string, string, number, number][];
  c: [string, [number, number][], number, number][];
  k: [number, number, number][];
};

const VEHICLE_KINDS: BuiltinKind[] = [
  "Vehicle",
  "Boat",
  "Garage",
  "Hovercraft",
  "Recall",
];

// The source compound outlines sit about 13 map units too far east and 16
// too far south of the places they name on the map pictures. The shift was
// measured on all five maps by moving the small compound outlines over the
// bright building pixels of the artwork (best building coverage at roughly
// the same offset on every map) and matches the School reference: the
// "School campus" outline then covers the School building and "Apartments"
// covers the apartment blocks east of it.
// Stored y counts UP from the bottom of the map, so north is +16 and west
// is -13.
const COMPOUND_SHIFT: [number, number] = [16, -13]; // [north, west]

function shiftRing(poly: [number, number][]): [number, number][] {
  const [dy, dx] = COMPOUND_SHIFT;
  const clamp = (v: number) => Math.max(0, Math.min(1024, v));
  return poly.map(([y, x]) => [clamp(y + dy), clamp(x + dx)] as [number, number]);
}

const cache = new Map<string, BuiltinMarker[]>();

// Warm the planner's starting map while the player is still waiting (for
// example on the Ready screen): kick off its knowledge data and its
// low-resolution preview image so the planner's first paint does not wait
// on them. Fire-and-forget and safe on the server (no window = no-op).
export function warmPlanner(map: string) {
  if (typeof window === "undefined") return;
  const file = FILES[map] ?? "erangel";
  void loadKnowledge(map).catch(() => {});
  const preview = new Image();
  preview.decoding = "async";
  preview.src = `/maps/${file}-preview.webp`;
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(() => {
      // Zoom-0 tiles are the first sharp layer the planner asks for.
      for (const [x, y] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const t = new Image();
        t.decoding = "async";
        t.src = `/maps/tiles/${file}/0/${x}_${y}.webp`;
      }
    });
  }
}

export async function loadKnowledge(map: string): Promise<BuiltinMarker[]> {
  const file = FILES[map] ?? "erangel";
  const hit = cache.get(file);
  if (hit) return hit;
  try {
    // v= busts old cached copies when the bundled data is regenerated.
    const res = await fetch(`/knowledge/${file}.json?v=3`);
    if (!res.ok) throw new Error(String(res.status));
    const raw = (await res.json()) as Raw;
    const out: BuiltinMarker[] = [];
    raw.v.forEach(([y, x, t], i) =>
      out.push({
        id: `~v${i}`,
        kind: VEHICLE_KINDS[t] ?? "Vehicle",
        at: [y, x],
      }),
    );
    raw.b.forEach(([name, type, y, x], i) =>
      out.push({ id: `~b${i}`, kind: "Building", at: [y, x], name, type }),
    );
    raw.c.forEach(([name, ring, z0, z1], i) => {
      const poly = shiftRing(ring);
      const n = poly.length || 1;
      const cy = poly.reduce((s, p) => s + p[0], 0) / n;
      const cx = poly.reduce((s, p) => s + p[1], 0) / n;
      out.push({
        id: `~c${i}`,
        kind: "Compound",
        at: [cy, cx],
        name,
        z: [z0, z1],
        poly,
      });
    });
    raw.k.forEach(([y, x, count], i) =>
      out.push({ id: `~k${i}`, kind: "Cluster", at: [y, x], count }),
    );
    cache.set(file, out);
    return out;
  } catch {
    const empty: BuiltinMarker[] = [];
    cache.set(file, empty);
    return empty;
  }
}

// Zoom level of the map on the knowledge data's 1..5 scale: 1 at the fitted
// whole-map view, 5 at the closest zoom.
export function zoomLevel(zoom: number, base: number, max: number): number {
  const span = Math.max(0.001, max - base);
  return 1 + 4 * Math.max(0, Math.min(1, (zoom - base) / span));
}

// Zoom rule for the built-in knowledge markers. Spawns, buildings and
// clusters show whenever their kind is ticked; named compound areas follow
// their own zoom range so the map stays readable: areas covering the whole
// map (1-5) always show, big regions (1-3) only at the whole-map view, and
// small compounds (3-5) from the first zoom step in, so their names appear
// once you zoom to them.
export function withinZoom(b: BuiltinMarker, level: number): boolean {
  if (b.kind === "Compound") {
    const z = b.z;
    if (!z || (z[0] <= 1 && z[1] >= 5)) return true;
    if (z[0] <= 1) return level < 2;
    return level >= 2;
  }
  return true;
}

export type KnowEdits = {
  // Built-in marker ids removed from this plan.
  off?: string[];
  // Built-in marker ids moved to a new position in this plan.
  at?: Record<string, [number, number]>;
};

// Where a built-in marker sits in this plan (its moved spot or its own).
export function spotAt(b: BuiltinMarker, edits?: KnowEdits): [number, number] {
  return edits?.at?.[b.id] ?? b.at;
}

export function spotOff(edits?: KnowEdits, id?: string): boolean {
  return !!id && !!edits?.off?.includes(id);
}
