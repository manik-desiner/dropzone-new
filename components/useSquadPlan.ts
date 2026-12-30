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
// Live feed (app/api/squad-plan): one held-open request that the server
// answers the instant the leader stores a mark, carrying only the new
// batches. A connection failure backs off to the classic poll below.
const FEED_RETRY_MS = 1500;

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
  // Cold start only (seq 0 / resync): the live feed delivers everything
  // after this incrementally, so this full-plan read runs once per mount.
  function pull(gen: number): Promise<boolean> {
    const s = c.current;
    if (!onRef.current || s.inFlight) return Promise.resolve(false);
    s.inFlight = true;
    return getSquadPlan(0)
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
        if (r.plan) {
          s.base = r.plan;
          s.seq = r.seq;
          show();
          return true;
        }
        // Empty log so far: adopt the reported position so the feed can
        // start from here.
        s.seq = r.seq || s.seq;
        return false;
      })
      .catch(() => {
        if (genRef.current !== gen) return false;
        s.inFlight = false;
        return false;
      });
  }

  // One held-open feed request: resolves true when new batches arrived.
  // The server answers immediately when the leader stores a mark.
  async function feedOnce(gen: number, signal: AbortSignal): Promise<boolean> {
    const s = c.current;
    const res = await fetch(`/api/squad-plan?since=${s.seq}`, {
      cache: "no-store",
      signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const r = (await res.json()) as {
      ok: boolean;
      seq: number;
      batches?: {
        seq: number;
        opId: string;
        name: string;
        at: string;
        mine: boolean;
        ops: PlanOp[];
      }[];
      last: SquadPlanLast | null;
    };
    if (genRef.current !== gen || !r.ok) return false;
    setError((e) => (e ? "" : e));
    setReady(true);
    const batches = r.batches ?? [];
    if (!batches.length) return false;
    // Apply only what is new, in log order; skip anything already folded
    // in (a retried response after a reconnect must not double-apply).
    let plan = c.current.base;
    const acked = new Set<string>();
    let advanced = false;
    for (const b of batches) {
      if (b.seq <= c.current.seq) continue;
      plan = applyOps(plan, b.ops);
      c.current.seq = b.seq;
      advanced = true;
      acked.add(b.opId);
      setLast({ name: b.name, at: b.at, mine: b.mine });
    }
    if (acked.size)
      c.current.pending = c.current.pending.filter((x) => !acked.has(x.opId));
    if (r.last) setLast(r.last);
    if (advanced) {
      c.current.base = plan;
      show();
      return true;
    }
    return false;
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
    // Live loop: one full-plan read to catch up, then hold a feed request
    // open that the server answers the instant a mark is stored. Each
    // answer carries only the new batches, which feedOnce applies on top
    // of the plan already shown — so a leader's mark paints after one
    // short round trip, not after a poll wait plus a full re-read. The
    // loop is entirely sequential (no concurrent pull/feed races), pauses
    // while the screen is hidden, and falls back to a full resync plus a
    // backoff pause only when the feed connection fails.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      });
    const loop = async () => {
      // Cold start: the one full read (may be skipped if a send is already
      // in flight — the feed below starts at seq 0 and delivers the log
      // incrementally, and show() keeps pending edits on top either way).
      try {
        await pull(gen);
      } catch {
        /* the feed retries below */
      }
      while (!stopped) {
        if (document.visibilityState !== "visible") {
          await sleep(POLL_MS);
          continue;
        }
        controller = new AbortController();
        let changed = false;
        try {
          changed = await feedOnce(gen, controller.signal);
        } catch (e) {
          if (stopped || (e instanceof DOMException && e.name === "AbortError")) {
            continue;
          }
          // Feed broke (dropped connection, server restart): resync with
          // one full read, then back off briefly before listening again.
          try {
            await pull(gen);
          } catch {
            /* retry on the next pass */
          }
          await sleep(FEED_RETRY_MS);
          continue;
        } finally {
          controller = null;
        }
        // Batches arrived -> listen again at once for the next mark.
        // Nothing arrived -> the server held this request and timed out;
        // re-listen straight away (it is already paced by the hold).
        void changed;
      }
    };
    void loop();
    // Returning to the screen: interrupt a held feed so the loop re-checks
    // for marks made while it was away right away.
    const wake = () => {
      if (document.visibilityState === "visible") controller?.abort();
    };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      controller?.abort();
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
