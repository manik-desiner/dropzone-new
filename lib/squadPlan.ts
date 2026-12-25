// Shared squad planner: the Map Planner opened from Team Discussion's
// "Start planning" button is one map shared by the whole team. Every player
// in the team can draw on it and every change shows up on the others'
// planners within a couple of seconds.
//
// Changes travel as small edit operations (one shape added / erased /
// changed, rings or zones moved, map switched), so two players drawing at
// the same time both keep their marks. The server keeps an ordered log of
// the operations (table `teamPlanOps`) and the current plan is the log
// folded in order with `applyOps`. Pure module: used on the server
// (app/actions.ts) and in the browser (components/plan.tsx).
import { z } from "zod";
import {
  knowEdits,
  ring,
  shape,
  spot,
  zone,
  type Ring,
  type Shape,
  type Spot,
  type Work,
  type Zone,
} from "./work";

export type Point = [number, number];
export type KnowEdits = z.infer<typeof knowEdits>;
// The part of a plan the squad shares (map, drawings and markers — not
// title/notes, which only live in each player's own library).
export type SquadPlan = {
  map: string;
  shapes: Shape[];
  zones: Zone[];
  knowledge: Spot[];
  rings: Ring[];
  knowEdits?: KnowEdits;
};

const pt = z.tuple([z.number().min(0).max(1024), z.number().min(0).max(1024)]);

export const planOp = z.discriminatedUnion("t", [
  // Switch the map (the built-in knowledge edits belong to the old map).
  z.object({ t: z.literal("map"), map: z.string().max(60) }),
  // Add a drawing, or replace the one with the same id (extending a route,
  // moving a marker...).
  z.object({ t: z.literal("shape"), shape }),
  // Erase a drawing.
  z.object({ t: z.literal("del"), id: z.string().min(1).max(40) }),
  z.object({ t: z.literal("zones"), zones: z.array(zone).max(8) }),
  z.object({ t: z.literal("rings"), rings: z.array(ring).max(8) }),
  // Add a knowledge marker, or replace it (moved to a new spot).
  z.object({ t: z.literal("spot"), spot }),
  // Remove a knowledge marker. Ids starting with "~" are built-in markers:
  // removing one switches it off in this plan (stored in knowEdits.off).
  z.object({ t: z.literal("spotDel"), id: z.string().min(1).max(40) }),
  // Switch a built-in marker back on.
  z.object({ t: z.literal("spotOn"), id: z.string().min(1).max(40) }),
  // Move a built-in marker (stored in knowEdits.at).
  z.object({ t: z.literal("spotAt"), id: z.string().min(1).max(40), at: pt }),
  z.object({ t: z.literal("spotAtDel"), id: z.string().min(1).max(40) }),
]);
export type PlanOp = z.infer<typeof planOp>;

export function blankPlan(): SquadPlan {
  return { map: "Erangel", shapes: [], zones: [], knowledge: [], rings: [] };
}

// The shared fields of a full plan (the planner's working copy).
export function planFromWork(w: Work): SquadPlan {
  return {
    map: w.map,
    shapes: w.shapes,
    zones: w.zones,
    knowledge: w.knowledge,
    rings: w.rings ?? [],
    knowEdits: w.knowEdits,
  };
}

// One operation applied to a plan; returns a new plan (unchanged fields are
// reused). Unknown / stale operations are harmless no-ops.
export function applyOp(s: SquadPlan, op: PlanOp): SquadPlan {
  switch (op.t) {
    case "map":
      return { ...s, map: op.map, knowEdits: undefined };
    case "shape": {
      const i = s.shapes.findIndex((x) => x.id === op.shape.id);
      if (i < 0) return { ...s, shapes: [...s.shapes, op.shape] };
      const shapes = s.shapes.slice();
      shapes[i] = op.shape;
      return { ...s, shapes };
    }
    case "del":
      return s.shapes.some((x) => x.id === op.id)
        ? { ...s, shapes: s.shapes.filter((x) => x.id !== op.id) }
        : s;
    case "zones":
      return { ...s, zones: op.zones };
    case "rings":
      return { ...s, rings: op.rings };
    case "spot": {
      const i = s.knowledge.findIndex((x) => x.id === op.spot.id);
      if (i < 0) return { ...s, knowledge: [...s.knowledge, op.spot] };
      const knowledge = s.knowledge.slice();
      knowledge[i] = op.spot;
      return { ...s, knowledge };
    }
    case "spotDel": {
      if (!op.id.startsWith("~"))
        return s.knowledge.some((x) => x.id === op.id)
          ? { ...s, knowledge: s.knowledge.filter((x) => x.id !== op.id) }
          : s;
      const off = s.knowEdits?.off ?? [];
      if (off.includes(op.id)) return s;
      return { ...s, knowEdits: { ...s.knowEdits, off: [...off, op.id] } };
    }
    case "spotOn": {
      const off = s.knowEdits?.off ?? [];
      if (!off.includes(op.id)) return s;
      return {
        ...s,
        knowEdits: { ...s.knowEdits, off: off.filter((x) => x !== op.id) },
      };
    }
    case "spotAt":
      return {
        ...s,
        knowEdits: {
          ...s.knowEdits,
          at: { ...s.knowEdits?.at, [op.id]: op.at },
        },
      };
    case "spotAtDel": {
      const at = s.knowEdits?.at;
      if (!at || !(op.id in at)) return s;
      const next = { ...at };
      delete next[op.id];
      return { ...s, knowEdits: { ...s.knowEdits, at: next } };
    }
  }
}

export function applyOps(s: SquadPlan, ops: PlanOp[]): SquadPlan {
  return ops.reduce(applyOp, s);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The operations that turn plan `a` into plan `b`. Used to share a local
// edit (diff of what was on screen before and after) and, reversed, to undo
// or redo it without touching marks teammates added in the meantime.
export function diffPlan(a: SquadPlan, b: SquadPlan): PlanOp[] {
  const ops: PlanOp[] = [];
  // Drawings, by id.
  const aShapes = new Map(a.shapes.map((s) => [s.id, s]));
  const bShapes = new Map(b.shapes.map((s) => [s.id, s]));
  for (const s of a.shapes) if (!bShapes.has(s.id)) ops.push({ t: "del", id: s.id });
  for (const s of b.shapes) {
    const o = aShapes.get(s.id);
    if (!o || !same(o, s)) ops.push({ t: "shape", shape: s });
  }
  if (!same(a.zones, b.zones)) ops.push({ t: "zones", zones: b.zones });
  if (!same(a.rings, b.rings)) ops.push({ t: "rings", rings: b.rings });
  // Knowledge markers, by id.
  const aSpots = new Map(a.knowledge.map((s) => [s.id, s]));
  const bSpots = new Map(b.knowledge.map((s) => [s.id, s]));
  for (const s of a.knowledge)
    if (!bSpots.has(s.id)) ops.push({ t: "spotDel", id: s.id });
  for (const s of b.knowledge) {
    const o = aSpots.get(s.id);
    if (!o || !same(o, s)) ops.push({ t: "spot", spot: s });
  }
  // Map and the edits to the built-in knowledge. Switching the map clears
  // the built-in edits, so diff them against "none" in that case.
  let ea: KnowEdits | undefined = a.knowEdits;
  if (a.map !== b.map) {
    ops.push({ t: "map", map: b.map });
    ea = undefined;
  }
  const eb: KnowEdits = b.knowEdits ?? {};
  const aOff = new Set(ea?.off ?? []);
  const bOff = new Set(eb.off ?? []);
  for (const id of aOff) if (!bOff.has(id)) ops.push({ t: "spotOn", id });
  for (const id of bOff) if (!aOff.has(id)) ops.push({ t: "spotDel", id });
  const aa = ea?.at ?? {};
  const ba = eb.at ?? {};
  for (const id of Object.keys(aa))
    if (!(id in ba)) ops.push({ t: "spotAtDel", id });
  for (const id of Object.keys(ba))
    if (!(id in aa) || !same(aa[id], ba[id]))
      ops.push({ t: "spotAt", id, at: ba[id] });
  return ops;
}
