"use client";
import { useEffect, useRef, useState } from "react";
import { getSquadPlan, pushSquadOps, type SquadPlanLast } from "@/app/actions";
import { applyOps, blankPlan, type PlanOp, type SquadPlan } from "@/lib/squadPlan";

// How often the planner checks for changes made by teammates. After a
// change arrives the next check follows at once (see the loop in the
// effect), so a leader drawing continuously streams to teammates almost
// live instead of in 1.2s chunks.
const POLL_MS = 1200;
// Ring drags move on every pointer move. Send the position right away and
// again every ~90ms while it keeps moving (latest position wins), so
// teammates watch the circle travel instead of seeing it jump at drag end.
const DRAG_MS = 90;

type Batch = { opId: string; ops: PlanOp[]; sent: boolean };

const newId = () =>
  Math.random().toString(36).slice(2, 10) +
  Math.random().toString(36).slice(2, 10) +
  Date.now().toString(36);

// Keeps the Map Planner in step with the team's shared plan. `allowEdit` is
// true only for the team leader: members still receive every change live,
// but their local edits are never queued or sent.
//
// `base` is the plan confirmed by the server at log position `seq`;
// `pending` holds the leader's changes that the server has not confirmed
// yet. What is shown is always base + pending, so an edit appears at once
// and is re-applied on top of the server's latest plan when it comes in. The
// server's log position is the single order everyone agrees on, so all
// planners end up with the same map.
export function useSquadPlan(
  active: boolean,
  uid: string,
  allowEdit: boolean,
  apply: (plan: SquadPlan) => void,
) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [last, setLast] = useState<SquadPlanLast | null>(null);
  const c = useRef({
    base: blankPlan(),
    seq: 0,
    pending: [] as Batch[],
    shown: "",
    drag: null as ReturnType<typeof setTimeout> | null,
    lastDragSent: 0,
    inFlight: false,
  });
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const onRef = useRef(false);
  onRef.current = active && !!uid;
  // Only the team leader may send changes; everyone else only pulls the plan.
  const allowRef = useRef(false);
  allowRef.current = onRef.current && allowEdit;
  const genRef = useRef(0);

  // What the player should see: the confirmed plan plus our own changes
  // still on the way. Only patches the planner when it actually changed.
  function show() {
    const s = c.current;
    let plan = s.base;
    for (const b of s.pending) plan = applyOps(plan, b.ops);
    const json = JSON.stringify(plan);
    if (json !== s.shown) {
      s.shown = json;
      applyRef.current(plan);
    }
  }

  function drop(opId: string, message: string) {
    const s = c.current;
    const i = s.pending.findIndex((b) => b.opId === opId);
    if (i < 0) return;
    s.pending.splice(i, 1);
    show();
    setError(message);
  }

  // One batch at a time: sending several batches in parallel lets them
  // reach the server out of order, and a later batch landing first would
  // briefly paint a plan that is missing the earlier mark. The next batch
  // goes out as soon as the previous one is stored (or dropped), which on
  // a healthy connection is a single round trip.
  function pump() {
    const s = c.current;
    if (s.inFlight) return;
    const b = s.pending.find((x) => !x.sent);
    if (!b) return;
    b.sent = true;
    s.inFlight = true;
    const done = () => {
      s.inFlight = false;
      pump();
    };
    pushSquadOps(b.opId, b.ops)
      .then((r) => {
        if (!r.ok) drop(b.opId, r.error);
        else setError((e) => (e ? "" : e));
      })
      .catch(() =>
        drop(
          b.opId,
          "Could not sync your change. Check your connection and try again.",
        ),
      )
      .finally(done);
  }

  function flush() {
    const s = c.current;
    if (s.drag) {
      clearTimeout(s.drag);
      s.drag = null;
    }
    pump();
  }

  // Share one local change with the team (leader only).
  function send(ops: PlanOp[]) {
    const s = c.current;
    if (!allowRef.current || !ops.length) return;
    const rings = ops.every((o) => o.t === "rings");
    const tail = s.pending[s.pending.length - 1];
    if (
      rings &&
      tail &&
      !tail.sent &&
      tail.ops.length > 0 &&
      tail.ops.every((o) => o.t === "rings")
    ) {
      // The drag is still moving the rings: keep only the latest position.
      tail.ops = ops;
    } else {
      s.pending.push({ opId: newId(), ops, sent: false });
    }
    show();
    if (rings) {
      // Stream the drag: the first position goes out immediately, then at
      // most one flush per DRAG_MS while it keeps moving. The final
      // position is flushed by the drag-end timer (and by flush() calls
      // from later edits), so teammates end on the exact spot.
      const now = Date.now();
      if (now - s.lastDragSent >= DRAG_MS) {
        s.lastDragSent = now;
        pump();
      }
      if (s.drag) clearTimeout(s.drag);
      s.drag = setTimeout(() => {
        s.drag = null;
        s.lastDragSent = Date.now();
        flush();
      }, DRAG_MS);
    } else flush();
  }

  // Fetch once; resolves true when the server sent a newer plan. A failed
  // fetch resolves false and leaves the last shown plan untouched.
  function pull(gen: number): Promise<boolean> {
    const s = c.current;
    if (!onRef.current || s.inFlight) return Promise.resolve(false);
    s.inFlight = true;
    return getSquadPlan(s.seq)
      .then((r) => {
        if (genRef.current !== gen) return false;
        s.inFlight = false;
        if (!r.ok) {
          setError(r.error);
          return false;
        }
        setError((e) => (e ? "" : e));
        setReady(true);
        setLast(r.last);
        if (r.acks.length) {
          const acked = new Set(r.acks);
          s.pending = s.pending.filter((b) => !acked.has(b.opId));
        }
        if (r.plan && r.seq >= s.seq) {
          s.base = r.plan;
          s.seq = r.seq;
          show();
          return true;
        }
        show();
        return false;
      })
      .catch(() => {
        if (genRef.current !== gen) return false;
        s.inFlight = false;
        return false;
      });
  }

  useEffect(() => {
    const s = c.current;
    genRef.current += 1;
    const gen = genRef.current;
    // Start clean for this account / team.
    s.base = blankPlan();
    s.seq = 0;
    s.pending = [];
    s.shown = "";
    s.inFlight = false;
    if (s.drag) {
      clearTimeout(s.drag);
      s.drag = null;
    }
    setReady(false);
    setError("");
    setLast(null);
    s.lastDragSent = 0;
    if (!(active && uid)) return;
    // Show the blank shared plan first; edits made before the first answer
    // lands are applied on top of the team's plan when it arrives.
    show();
    // Poll loop: fetch, and if the leader just changed something fetch
    // again straight away (up to a few in a row) instead of waiting out
    // the next 1.2s tick — a mark appears after one round trip, not one
    // round trip plus a poll wait. When nothing changed we settle back to
    // the calm POLL_MS rhythm, and only while the screen is visible.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState !== "visible") {
        timer = setTimeout(loop, POLL_MS);
        return;
      }
      let changed = false;
      try {
        changed = await pull(genRef.current);
      } catch {
        changed = false;
      }
      if (stopped) return;
      let burst = 0;
      while (changed && burst < 4 && !stopped) {
        burst += 1;
        if (document.visibilityState !== "visible") break;
        try {
          changed = await pull(genRef.current);
        } catch {
          changed = false;
        }
      }
      if (!stopped) timer = setTimeout(loop, POLL_MS);
    };
    void loop();
    // Coming back to the planner should show teammates' latest changes.
    const wake = () => {
      if (document.visibilityState === "visible") void pull(genRef.current);
    };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
    // `allowEdit` is read through allowRef on every render, so a leadership
    // change (being promoted or handing over) takes effect without resetting
    // the plan or pulling it a second time.
  }, [active, uid]);

  return { ready, error, last, send };
}
