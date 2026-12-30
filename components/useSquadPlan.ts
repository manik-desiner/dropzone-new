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
// A feed request that has not answered after this long is treated as a dead
// connection and retried (the server itself holds it for at most 20s).
const FEED_TIMEOUT_MS = 25_000;
// A batch that gets no answer in this long is retried with the SAME opId
// (the server stores each opId only once, so a retry can never duplicate).
const PUSH_TIMEOUT_MS = 8_000;
// Waits between retries of a batch that hit a network error, a timeout or
// the "sync is going too fast" guard. After the last one the change is
// dropped with an error instead of blocking every later mark behind it.
const RETRY_MS = [500, 1000, 2000, 3000, 5000];

// `sent` = a request for this batch is in flight; `tried` = the server may
// already have received it (so its ops must never be changed, only the same
// batch retried — the server ignores a repeated opId).
type Batch = { opId: string; ops: PlanOp[]; sent: boolean; tried: boolean };

const newId = () =>
  Math.random().toString(36).slice(2, 10) +
  Math.random().toString(36).slice(2, 10) +
  Date.now().toString(36);

// Failures worth retrying: connection drops/timeouts and the rate guard.
// "Only the leader can edit", "not in a team", "log in" and invalid ops are
// final and drop at once with their message.
function retryable(message: string) {
  return /too fast|connection|timed out/i.test(message);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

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
    pulling: false,
    retry: null as ReturnType<typeof setTimeout> | null,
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
    if (s.inFlight || s.retry) return;
    const b = s.pending.find((x) => !x.sent);
    if (!b) return;
    b.sent = true;
    b.tried = true;
    s.inFlight = true;
    // Try the batch; on a retryable failure wait (RETRY_MS[n]) and send the
    // SAME opId + ops again. Every wait happens here, one batch at a time,
    // so a mark can never be queued behind an unbounded backlog.
    const attempt = (n: number) => {
      if (!s.pending.includes(b)) {
        // The feed confirmed this batch while we were waiting to retry.
        s.inFlight = false;
        pump();
        return;
      }
      const later = () => {
        if (n >= RETRY_MS.length) return false;
        if (!s.pending.includes(b)) return false; // already confirmed by feed
        s.retry = setTimeout(() => {
          s.retry = null;
          s.inFlight = true;
          attempt(n + 1);
        }, RETRY_MS[n]);
        return true;
      };
      withTimeout(pushSquadOps(b.opId, b.ops), PUSH_TIMEOUT_MS)
        .then((r) => {
          s.inFlight = false;
          if (r.ok) {
            setError((e) => (e ? "" : e));
            pump();
            return;
          }
          if (retryable(r.error)) {
            setError(r.error);
            if (!later()) {
              drop(b.opId, r.error);
              pump();
            }
            return;
          }
          drop(b.opId, r.error);
          pump();
        })
        .catch(() => {
          s.inFlight = false;
          if (!later()) {
            drop(
              b.opId,
              "Could not sync your change. Check your connection and try again.",
            );
            pump();
          }
        });
    };
    attempt(0);
  }

  function flush() {
    const s = c.current;
    if (s.drag) {
      clearTimeout(s.drag);
      s.drag = null;
    }
    pump();
  }

  // Two single op batches describe the same object being updated live (a
  // growing pencil stroke with one shape id, or its retraction): the older
  // position is expendable while it has not been sent yet.
  function sameLiveTarget(a: PlanOp, b: PlanOp) {
    if (a.t === "shape" && b.t === "shape")
      return a.shape.id === b.shape.id;
    if (a.t === "shape" && b.t === "del") return a.shape.id === b.id;
    return false;
  }

  // Share one local change with the team (leader only).
  function send(ops: PlanOp[]) {
    const s = c.current;
    if (!allowRef.current || !ops.length) return;
    const rings = ops.every((o) => o.t === "rings");
    const tail = s.pending[s.pending.length - 1];
    // A batch the server may already hold (sent / tried) is never edited:
    // a retry must send exactly the ops that belonged to its opId.
    const fresh = tail && !tail.sent && !tail.tried;
    if (
      rings &&
      fresh &&
      tail.ops.length > 0 &&
      tail.ops.every((o) => o.t === "rings")
    ) {
      // The drag is still moving the rings: keep only the latest position.
      tail.ops = ops;
    } else if (
      // Live pencil streaming: at most ONE unsent stroke position waits
      // behind the frame in flight, and every new frame replaces it. This
      // is what keeps a long drawing from building a minutes-long queue:
      // intermediate positions are dropped, only the latest (and then the
      // final, exact stroke) is sent.
      ops.length === 1 &&
      fresh &&
      tail.ops.length === 1 &&
      sameLiveTarget(tail.ops[0], ops[0])
    ) {
      tail.ops = ops;
    } else {
      s.pending.push({ opId: newId(), ops, sent: false, tried: false });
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
    // `pulling` is separate from `inFlight` (a push): a leader's own batch
    // on the way must never cause a cold start / resync read to be skipped.
    if (!onRef.current || s.pulling) return Promise.resolve(false);
    s.pulling = true;
    return getSquadPlan(0)
      .then((r) => {
        if (genRef.current !== gen) return false;
        s.pulling = false;
        if (!r.ok) {
          setError(r.error);
          return false;
        }
        setError((e) => (e ? "" : e));
        setReady(true);
        setLast(r.last);
        // Anything the server already has is no longer pending locally,
        // even if its ack was missed (e.g. the response to a push was lost
        // and this resync came first).
        const acked = new Set(r.acks);
        if (acked.size)
          s.pending = s.pending.filter((x) => !acked.has(x.opId));
        if (r.plan) {
          s.base = r.plan;
          s.seq = r.seq;
          show();
          return true;
        }
        // Empty log so far: adopt the reported position so the feed can
        // start from here.
        s.seq = Math.max(s.seq, r.seq || 0);
        show();
        return false;
      })
      .catch(() => {
        if (genRef.current !== gen) return false;
        s.pulling = false;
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
    if (!res.ok) {
      const err = new Error(String(res.status)) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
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
    s.pulling = false;
    if (s.retry) {
      clearTimeout(s.retry);
      s.retry = null;
    }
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
        const started = Date.now();
        // A held feed answers within ~20s (or at once when a mark lands).
        // If the connection silently dies, abort and listen again instead
        // of waiting forever on a promise that never settles.
        const kill = setTimeout(() => controller?.abort(), FEED_TIMEOUT_MS);
        let timedOut = false;
        try {
          changed = await feedOnce(gen, controller.signal);
        } catch (e) {
          if (stopped) break;
          if (e instanceof DOMException && e.name === "AbortError") {
            // Focus/visibility wake (or our own timeout): listen again
            // straight away — the feed starts from our current seq, so
            // nothing is lost or re-applied.
            timedOut = Date.now() - started >= FEED_TIMEOUT_MS;
            if (timedOut) await sleep(50);
            continue;
          }
          // Signed out or no longer in the team: retrying every 1.5s just
          // fills the server's error log with 401/403s (and the host's
          // observability panel). Show the reason and re-check rarely, so
          // the planner recovers by itself after a fresh login / rejoin.
          const status = (e as { status?: number })?.status;
          if (status === 401 || status === 403) {
            setError(
              status === 401
                ? "Your session ended. Log in again to keep planning with your squad."
                : "You are not in a squad team anymore.",
            );
            await sleep(15_000);
            continue;
          }
          // Feed broke (dropped connection, server restart, platform
          // timeout): resync with one full read, then back off briefly
          // before listening again.
          try {
            await pull(gen);
          } catch {
            /* retry on the next pass */
          }
          await sleep(FEED_RETRY_MS);
          continue;
        } finally {
          clearTimeout(kill);
          controller = null;
        }
        // Batches arrived -> listen again at once for the next mark.
        // Nothing arrived -> the server normally held the request ~20s, so
        // re-listening is already paced. If it answered almost immediately
        // with nothing (e.g. an aborted server-side hold), pause briefly so
        // a misbehaving server cannot turn this into a tight request loop
        // that competes with the leader's pushes.
        if (!changed && Date.now() - started < 250) await sleep(400);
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
