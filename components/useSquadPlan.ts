"use client";
import { useEffect, useRef, useState } from "react";
import { getSquadPlan, pushSquadOps, type SquadPlanLast } from "@/app/actions";
import { applyOps, blankPlan, type PlanOp, type SquadPlan } from "@/lib/squadPlan";

// How often the planner checks for changes made by teammates.
const POLL_MS = 1200;
// Ring drags move on every pointer move: wait briefly after the last move
// and send the final position as one change.
const DRAG_MS = 250;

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

  function flush() {
    const s = c.current;
    if (s.drag) {
      clearTimeout(s.drag);
      s.drag = null;
    }
    for (const b of s.pending) {
      if (b.sent) continue;
      b.sent = true;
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
        );
    }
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
      if (!s.drag)
        s.drag = setTimeout(() => {
          s.drag = null;
          flush();
        }, DRAG_MS);
    } else flush();
  }

  function pull(gen: number) {
    const s = c.current;
    if (!onRef.current || s.inFlight) return;
    s.inFlight = true;
    getSquadPlan(s.seq)
      .then((r) => {
        if (genRef.current !== gen) return;
        s.inFlight = false;
        if (!r.ok) {
          setError(r.error);
          return;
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
        }
        show();
      })
      .catch(() => {
        if (genRef.current !== gen) return;
        s.inFlight = false;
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
    if (!(active && uid)) return;
    // Show the blank shared plan first; edits made before the first answer
    // lands are applied on top of the team's plan when it arrives.
    show();
    pull(gen);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") pull(genRef.current);
    }, POLL_MS);
    // Coming back to the planner should show teammates' latest changes.
    const wake = () => {
      if (document.visibilityState === "visible") pull(genRef.current);
    };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
    // `allowEdit` is read through allowRef on every render, so a leadership
    // change (being promoted or handing over) takes effect without resetting
    // the plan or pulling it a second time.
  }, [active, uid]);

  return { ready, error, last, send };
}
