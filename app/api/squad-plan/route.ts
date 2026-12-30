import { headers } from "next/headers";
import { and, eq, gt, asc } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { teamPlanOps, teamMembers } from "@/lib/db/schema";
import { waitPlan } from "@/lib/planFeed";

// Live feed for the shared squad planner (long-poll).
//
// The viewers used to poll getSquadPlan every ~1.2s and each answer
// re-folded the WHOLE op log into a full plan, so a leader's mark waited
// up to a poll cycle plus a full-plan round trip. This feed instead holds
// the request open server-side and returns the instant the leader stores
// a new mark — carrying only the new batches since the viewer's position.
// The client applies them on top of the plan it already has, so a mark
// paints after a single short round trip, with no waiting for a timer.
//
// Lives in this server process (like squad voice); the wait is also woken
// by periodic database re-checks, so it stays correct across processes.

export const dynamic = "force-dynamic";

// Keep the hold comfortably below the shortest serverless function limit
// (10s on Vercel Hobby without Fluid compute). A 20s hold was killed by the
// platform first, which logged 504 timeouts in observability. The client
// simply opens the next held request as soon as this one answers.
const HOLD_MS = 8_000;
// A viewer and the leader on Vercel usually run on different instances, so
// the in-process notifyPlan wake-up does not reach across; this timer is
// what delivers cross-instance marks. 1.5s max instead of up to 2s+.
const RECHECK_MS = 1_500;
const MAX_BATCHES = 100;

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  const me = session?.user;
  if (!me) return Response.json({ ok: false, error: "Log in to plan with your squad." }, { status: 401 });

  const mine = await db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.userId, me.id))
    .limit(1);
  if (!mine.length)
    return Response.json({ ok: false, error: "Create or join a squad team first." }, { status: 403 });
  const teamId = mine[0].teamId;

  const rawSince = Number(new URL(req.url).searchParams.get("since"));
  const since = Number.isFinite(rawSince) ? Math.max(0, Math.floor(rawSince)) : 0;

  const fetchBatches = () =>
    db
      .select({
        seq: teamPlanOps.seq,
        opId: teamPlanOps.opId,
        userId: teamPlanOps.userId,
        name: teamPlanOps.name,
        ops: teamPlanOps.ops,
        createdAt: teamPlanOps.createdAt,
      })
      .from(teamPlanOps)
      .where(and(eq(teamPlanOps.teamId, teamId), gt(teamPlanOps.seq, since)))
      .orderBy(asc(teamPlanOps.seq))
      .limit(MAX_BATCHES);

  let rows = await fetchBatches();
  if (!rows.length) {
    const deadline = Date.now() + HOLD_MS;
    // Stop checking the database the moment the viewer closes the planner
    // (tab closed, phone locked, navigated away) instead of doing a query
    // every 2s for a client that is no longer there.
    while (Date.now() < deadline && !req.signal.aborted) {
      await waitPlan(teamId, Math.min(RECHECK_MS, deadline - Date.now()));
      if (req.signal.aborted) break;
      rows = await fetchBatches();
      if (rows.length) break;
    }
  }

  const batches = rows.map((r) => ({
    seq: r.seq,
    opId: r.opId,
    name: r.name,
    at: r.createdAt.toISOString(),
    mine: r.userId === me.id,
    ops: r.ops,
  }));
  const tail = rows[rows.length - 1];
  return Response.json({
    ok: true,
    seq: tail ? tail.seq : since,
    batches,
    last: tail
      ? { name: tail.name, at: tail.createdAt.toISOString(), mine: tail.userId === me.id }
      : null,
  });
}
