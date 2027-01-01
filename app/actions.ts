"use server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { messages, plays, posts, teamPlanOps, teams, teamMembers } from "@/lib/db/schema";
import { schema, Work } from "@/lib/work";
import {
  applyOps,
  blankPlan,
  planOp,
  type PlanOp,
  type SquadPlan,
} from "@/lib/squadPlan";
import { eq, and, asc, desc } from "drizzle-orm";
import { randomInt } from "node:crypto";
import { notifyPlan } from "@/lib/planFeed";
import { rateOk, tryAction } from "@/lib/rateLimit";
import { cached, cacheDrop } from "@/lib/cache";
import { z } from "zod";
async function owner() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw Error("Unauthorized");
  return session.user.id;
}
export async function history() {
  const userId = await owner();
  // One player's saved work; remembered briefly and cleared on save/remove
  // below, so reopening My Library or returning from the editor skips a DB
  // round trip.
  const rows = await cached(`plays:${userId}`, 10_000, () =>
    db
      .select({ id: plays.id, data: plays.data, updated: plays.updated })
      .from(plays)
      .where(eq(plays.userId, userId))
      .orderBy(desc(plays.updated)),
  );
  return [...rows];
}
export async function save(input: Work, id?: string) {
  const userId = await owner(),
    data = schema.parse(input);
  const result = id
    ? await db
        .update(plays)
        .set({ data, updated: new Date() })
        .where(and(eq(plays.userId, userId), eq(plays.id, z.uuid().parse(id))))
        .returning({ id: plays.id })
    : await db
        .insert(plays)
        .values({ userId, data })
        .returning({ id: plays.id });
  if (!result.length) throw Error("Unavailable");
  cacheDrop(`plays:${userId}`);
  return result[0].id;
}
export async function remove(id: string) {
  const userId = await owner();
  await db
    .delete(plays)
    .where(and(eq(plays.userId, userId), eq(plays.id, z.uuid().parse(id))));
  cacheDrop(`plays:${userId}`);
}

// --- Team Discussion -------------------------------------------------------
// One shared board: every player can read it; posting needs a signed-in user
// (guests are asked to log in from the discussion screen).
export type PostRow = {
  id: string;
  name: string;
  body: string;
  at: string;
  mine: boolean;
};

async function viewer() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function listPosts(): Promise<PostRow[]> {
  const me = await viewer();
  // The board is the same for every player, so one recent copy is shared by
  // all of them for a few seconds; posting/removing clears it right away.
  // `mine` depends on who is asking, so it is worked out per caller.
  const rows = await cached("posts", 4_000, () =>
    db
      .select({
        id: posts.id,
        userId: posts.userId,
        name: posts.name,
        body: posts.body,
        createdAt: posts.createdAt,
      })
      .from(posts)
      .orderBy(desc(posts.createdAt))
      .limit(100),
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    body: r.body,
    at: r.createdAt.toISOString(),
    mine: !!me && me.id === r.userId,
  }));
}

export async function addPost(text: string): Promise<void> {
  const me = await viewer();
  if (!me) throw Error("Unauthorized");
  if (!rateOk(`post:${me.id}`, 10, 60_000)) throw Error("You're posting too fast. Wait a moment and try again.");
  const body = String(text ?? "").trim();
  if (!body || body.length > 1000) throw Error("Write a message first (up to 1000 characters).");
  await db.insert(posts).values({ userId: me.id, name: me.name, body });
  cacheDrop("posts");
}

export async function removePost(id: string): Promise<void> {
  const userId = await owner();
  await db
    .delete(posts)
    .where(and(eq(posts.userId, userId), eq(posts.id, z.uuid().parse(id))));
  cacheDrop("posts");
}

// --- Squad chat (Team Discussion) -------------------------------------------
// Live chat between the members of the player's team. Polled by the chat
// panel while Team Discussion is open; actions return {ok:false,error}
// instead of throwing so the player sees the real reason.
export type ChatRow = {
  id: string;
  name: string;
  body: string;
  at: string;
  mine: boolean;
};
// Messages of the player's team chat, oldest first. `null` when the player
// is not logged in or not in a team (the chat panel stays hidden then).
export async function listChat(): Promise<ChatRow[] | null> {
  const me = await viewer();
  if (!me) return null;
  const m = await membership(me.id);
  if (!m) return null;
  // Every open member polls the chat; one shared copy per team for about a
  // second means five viewers no longer mean five identical queries.
  // Sending or deleting a message (or disbanding the team) clears it at once.
  const rows = await cached(`chat:${m.teamId}`, 1_200, () =>
    db
      .select({
        id: messages.id,
        userId: messages.userId,
        name: messages.name,
        body: messages.body,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.teamId, m.teamId))
      .orderBy(desc(messages.createdAt))
      .limit(200),
  );
  return [...rows].reverse().map((r) => ({
    id: r.id,
    name: r.name,
    body: r.body,
    at: r.createdAt.toISOString(),
    mine: r.userId === me.id,
  }));
}
export type ChatResult =
  | { ok: true; row: ChatRow }
  | { ok: false; error: string };
export async function sendChat(text: string): Promise<ChatResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in to chat with your squad." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: false, error: "Create or join a squad team first." };
  if (!rateOk(`chat:${me.id}`, 30, 60_000))
    return { ok: false, error: "You're sending messages too fast. Wait a moment." };
  const body = String(text ?? "").trim();
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > 1000)
    return { ok: false, error: "Keep messages under 1000 characters." };
  const [r] = await db
    .insert(messages)
    .values({ teamId: m.teamId, userId: me.id, name: me.name, body })
    .returning({ id: messages.id, createdAt: messages.createdAt });
  cacheDrop(`chat:${m.teamId}`);
  return {
    ok: true,
    row: {
      id: r.id,
      name: me.name,
      body,
      at: r.createdAt.toISOString(),
      mine: true,
    },
  };
}
export async function removeChat(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: false, error: "You are not in a team." };
  let mid: string;
  try {
    mid = z.uuid().parse(id);
  } catch {
    return { ok: false, error: "That message no longer exists." };
  }
  await db
    .delete(messages)
    .where(
      and(
        eq(messages.id, mid),
        eq(messages.userId, me.id),
        eq(messages.teamId, m.teamId),
      ),
    );
  cacheDrop(`chat:${m.teamId}`);
  return { ok: true };
}

// --- Shared squad planner ----------------------------------------------------
// The Map Planner opened from a team's "Start planning" is one map for the
// whole squad: only the team leader can edit it, and every change shows up on
// the other members' view-only planners within a second or two. Each edit is
// a small operation appended to the team's ordered log (`teamPlanOps`); the
// planners poll `getSquadPlan` and the leader pushes changes with
// `pushSquadOps`. Actions return {ok:false,error} instead of throwing so the
// player sees the reason.
export type SquadPlanLast = { name: string; at: string; mine: boolean };
export type SquadPlanSync =
  | {
      ok: true;
      // Highest log position included in this answer (pass back as `since`).
      seq: number;
      // The whole shared plan when anything changed after `since`; null when
      // the caller is already up to date (or the log is still empty).
      plan: SquadPlan | null;
      // opIds of the batches added after `since` (lets the sender drop its
      // optimistic copies of them).
      acks: string[];
      last: SquadPlanLast | null;
    }
  | { ok: false; error: string };

export async function getSquadPlan(since: number): Promise<SquadPlanSync> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in to plan with your squad." };
  const m = await membership(me.id);
  if (!m) return { ok: false, error: "Create or join a squad team first." };
  const from = Number.isFinite(since) ? Math.max(0, Math.floor(since)) : 0;
  const rows = await db
    .select({
      seq: teamPlanOps.seq,
      opId: teamPlanOps.opId,
      userId: teamPlanOps.userId,
      name: teamPlanOps.name,
      ops: teamPlanOps.ops,
      createdAt: teamPlanOps.createdAt,
    })
    .from(teamPlanOps)
    .where(eq(teamPlanOps.teamId, m.teamId))
    .orderBy(asc(teamPlanOps.seq));
  const tail = rows[rows.length - 1];
  const fresh = rows.some((r) => r.seq > from);
  let plan: SquadPlan | null = null;
  if (fresh) {
    plan = blankPlan();
    for (const r of rows) plan = applyOps(plan, r.ops);
  }
  return {
    ok: true,
    seq: tail ? tail.seq : 0,
    plan,
    acks: rows.filter((r) => r.seq > from).map((r) => r.opId),
    last: tail
      ? {
          name: tail.name,
          at: tail.createdAt.toISOString(),
          mine: tail.userId === me.id,
        }
      : null,
  };
}

export async function pushSquadOps(
  opId: string,
  ops: PlanOp[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in to plan with your squad." };
  // Identity + team membership + leader check in ONE query: this action runs
  // for every streamed pencil/ring frame, so each saved round trip here is
  // paid on every mark the leader makes.
  const mine = await db
    .select({ teamId: teamMembers.teamId, leaderId: teams.leaderId })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(eq(teamMembers.userId, me.id))
    .limit(1);
  if (!mine.length)
    return { ok: false, error: "You are not in a squad team." };
  if (mine[0].leaderId !== me.id)
    return {
      ok: false,
      error: "Only the team leader can edit the squad map.",
    };
  const teamId = mine[0].teamId;
  const id = String(opId ?? "");
  if (!/^[A-Za-z0-9_-]{8,48}$/.test(id))
    return { ok: false, error: "Could not sync that change." };
  // Live pencil/ring streaming legitimately sends many small batches (the
  // planner streams up to ~11 frames/s while the pencil is down). This
  // ceiling is only here to stop a runaway or abusive client from flooding
  // the shared op log, so it must sit well above normal drawing traffic:
  // 300 batches per 10s = 30/s, nearly 3x the fastest legitimate stream.
  if (!rateOk(`plan:${me.id}`, 300, 10_000))
    return { ok: false, error: "Plan sync is going too fast. Pause a moment." };
  let parsed: PlanOp[];
  try {
    if (!Array.isArray(ops) || !ops.length || ops.length > 300)
      throw new Error("bad batch");
    parsed = z.array(planOp).parse(ops);
  } catch {
    return { ok: false, error: "Could not sync that change." };
  }
  try {
    await db
      .insert(teamPlanOps)
      .values({
        teamId,
        opId: id,
        userId: me.id,
        name: me.name,
        ops: parsed,
      })
      // A retried batch keeps its opId: store it only once.
      .onConflictDoNothing({ target: teamPlanOps.opId });
  } catch {
    return {
      ok: false,
      error: "Could not sync that change. Check your connection and try again.",
    };
  }
  // Wake the live feed so waiting teammates get this mark right now.
  notifyPlan(teamId);
  return { ok: true };
}

// --- Squad teams (Team Discussion) ------------------------------------------
// A player creates a team (becomes its leader) and gets a short code to share;
// teammates join with that code. One team per player. The leader can hand
// leadership to another member. Actions return {ok:false,error} instead of
// throwing so the player sees the real reason in production builds.
export type TeamMember = {
  id: string;
  name: string;
  isLeader: boolean;
  me: boolean;
  ready: boolean;
};
export type TeamRow = {
  id: string;
  code: string;
  isLeader: boolean;
  members: TeamMember[];
  // ISO time the leader last tapped "Start planning", or null. Ready
  // non-leaders watch for this instead of polling the whole team.
  planningStartedAt: string | null;
};
export type TeamResult =
  | { ok: true; team: TeamRow | null }
  | { ok: false; error: string };

// Unambiguous characters only (no 0/O, 1/I/L).
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

function teamCode() {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++)
    out += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return out;
}
function cleanCode(raw: unknown) {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

// Team lookup used by screens that poll (team panel, chat, planner roster).
// Split into three cache entries with short lives (lib/cache.ts):
//   mu:<userId>  -> the team a player is in        (10s, changes only on join/leave)
//   mt:<teamId>  -> code, leader, "planning started" (0.9s, shared by all members)
//   tr:<teamId>  -> the member roster                (0.9s, shared by all members)
// Every action that changes a team calls cacheDrop on the keys it affects,
// so on the server that made the change the next read is fresh immediately;
// the short TTL bounds staleness across separate server instances.
type TeamInfo = {
  code: string;
  leaderId: string;
  planningStartedAt: string | null;
};

function teamInfo(teamId: string): Promise<TeamInfo | null> {
  return cached(`mt:${teamId}`, 900, async () => {
    const t = await db
      .select({
        code: teams.code,
        leaderId: teams.leaderId,
        planningStartedAt: teams.planningStartedAt,
      })
      .from(teams)
      .where(eq(teams.id, teamId))
      .limit(1);
    if (!t.length) return null;
    return {
      code: t[0].code,
      leaderId: t[0].leaderId,
      planningStartedAt: t[0].planningStartedAt?.toISOString() ?? null,
    };
  });
}

// The team a player belongs to (stale rows cleaned up).
async function membership(userId: string) {
  const teamId = await cached(`mu:${userId}`, 10_000, async () => {
    const mine = await db
      .select({ teamId: teamMembers.teamId })
      .from(teamMembers)
      .where(eq(teamMembers.userId, userId))
      .limit(1);
    return mine.length ? mine[0].teamId : null;
  });
  if (!teamId) return null;
  const t = await teamInfo(teamId);
  if (!t) {
    // The player points at a team that no longer exists: forget the cached
    // pointer and clean up any leftover rows.
    cacheDrop(`mu:${userId}`);
    await db.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
    return null;
  }
  return { teamId, ...t };
}

// Uncached membership for actions that are about to change the team: they
// must decide on the current database state, never a remembered one.
async function liveMembership(userId: string) {
  const mine = await db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.userId, userId))
    .limit(1);
  if (!mine.length) return null;
  const teamId = mine[0].teamId;
  const t = await db
    .select({
      code: teams.code,
      leaderId: teams.leaderId,
      planningStartedAt: teams.planningStartedAt,
    })
    .from(teams)
    .where(eq(teams.id, teamId))
    .limit(1);
  if (!t.length) {
    await db.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
    return null;
  }
  return {
    teamId,
    code: t[0].code,
    leaderId: t[0].leaderId,
    planningStartedAt: t[0].planningStartedAt?.toISOString() ?? null,
  };
}

async function teamFor(userId: string): Promise<TeamRow | null> {
  const m = await membership(userId);
  if (!m) return null;
  const rows = await cached(`tr:${m.teamId}`, 900, () =>
    db
      .select({
        userId: teamMembers.userId,
        name: teamMembers.name,
        ready: teamMembers.ready,
        joinedAt: teamMembers.joinedAt,
      })
      .from(teamMembers)
      .where(eq(teamMembers.teamId, m.teamId))
      .orderBy(asc(teamMembers.joinedAt), asc(teamMembers.id)),
  );
  return {
    id: m.teamId,
    code: m.code,
    isLeader: m.leaderId === userId,
    planningStartedAt: m.planningStartedAt,
    members: rows.map((r) => ({
      id: r.userId,
      name: r.name,
      isLeader: r.userId === m.leaderId,
      me: r.userId === userId,
      ready: r.ready,
    })),
  };
}

export async function getTeam(): Promise<TeamRow | null> {
  const me = await viewer();
  return me ? teamFor(me.id) : null;
}

// The next player in line for leadership: whoever joined earliest after the
// current leader (or the earliest remaining member if leadership was handed
// over manually). `teamFor` uses this same joinedAt + id order.
async function nextMember(teamId: string, excludeUserId: string) {
  const rows = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(eq(teamMembers.teamId, teamId))
    .orderBy(asc(teamMembers.joinedAt), asc(teamMembers.id));
  return rows.find((r) => r.userId !== excludeUserId)?.userId ?? null;
}

// Called when the leader leaves the squad Map Planner or Team Discussion.
// Leadership moves to the next member in line; the former leader stays in the
// team as a regular member. A solo leader keeps the team so they can return.
export async function handOverSquadLeadership(): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: true, team: null };
  if (m.leaderId !== me.id) return { ok: true, team: await teamFor(me.id) };
  const next = await nextMember(m.teamId, me.id);
  if (!next) return { ok: true, team: await teamFor(me.id) };
  await db.transaction(async (tx) => {
    await tx
      .update(teams)
      .set({ leaderId: next })
      .where(and(eq(teams.id, m.teamId), eq(teams.leaderId, me.id)));
    // The new leader does not mark ready; clear any earlier ready flag.
    await tx
      .update(teamMembers)
      .set({ ready: false })
      .where(
        and(eq(teamMembers.teamId, m.teamId), eq(teamMembers.userId, next)),
      );
  });
  cacheDrop(`mt:${m.teamId}`, `tr:${m.teamId}`);
  return { ok: true, team: await teamFor(me.id) };
}

// Non-leader members mark themselves ready (or not) while waiting for the
// leader to start the squad planner. The leader's own row is never counted.
export async function setTeamReady(ready: boolean): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first to mark yourself ready." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: false, error: "Join a team first to get ready." };
  if (m.leaderId === me.id)
    return {
      ok: false,
      error: "You are the team leader. Start planning once everyone else is ready.",
    };
  await db
    .update(teamMembers)
    .set({ ready: ready === true })
    .where(
      and(eq(teamMembers.teamId, m.teamId), eq(teamMembers.userId, me.id)),
    );
  // The lineup just changed, so a previous "planning started" no longer
  // applies: clearing it keeps ready teammates from auto-opening into a
  // stale session. The leader's next Start stamps a fresh time.
  await db
    .update(teams)
    .set({ planningStartedAt: null })
    .where(eq(teams.id, m.teamId));
  cacheDrop(`mt:${m.teamId}`, `tr:${m.teamId}`);
  return { ok: true, team: await teamFor(me.id) };
}

// The leader starts planning only after every other member has tapped Ready.
// Re-checked here so a teammate joining (or un-readying) at the last moment
// cannot be skipped by the button's client-side state.
export async function startTeamPlanning(): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first to start planning." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: false, error: "Create or join a team first." };
  if (m.leaderId !== me.id)
    return { ok: false, error: "Only the team leader can start planning." };
  const rows = await db
    .select({ userId: teamMembers.userId, ready: teamMembers.ready })
    .from(teamMembers)
    .where(eq(teamMembers.teamId, m.teamId));
  const waiting = rows.filter(
    (r) => r.userId !== m.leaderId && !r.ready,
  ).length;
  if (waiting > 0)
    return {
      ok: false,
      error: `Waiting for ${waiting} more ${waiting === 1 ? "player" : "players"} to get ready.`,
    };
  // Stamp the start time so every ready teammate's screen notices within
  // about a second and opens its planner on its own. Returned in the team
  // below, so the leader's own client needs no extra round trip either.
  await db
    .update(teams)
    .set({ planningStartedAt: new Date() })
    .where(eq(teams.id, m.teamId));
  cacheDrop(`mt:${m.teamId}`);
  return { ok: true, team: await teamFor(me.id) };
}

// "Invite teammates": creates a team led by the player and returns its code.
export async function createTeam(): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first to create a team." };
  // A light membership check first: the common case (not in a team yet)
  // skips loading the full roster. Uses the database directly so a just-left
  // team is never mistaken for the current one.
  if (await liveMembership(me.id)) return { ok: true, team: await teamFor(me.id) };
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = teamCode();
    try {
      const t = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(teams)
          .values({ code, leaderId: me.id })
          .returning({ id: teams.id, code: teams.code });
        await tx
          .insert(teamMembers)
          .values({ teamId: row.id, userId: me.id, name: me.name });
        return row;
      });
      cacheDrop(`mu:${me.id}`, `tr:${t.id}`);
      // The player who just created the team is its only member, so the
      // answer needs no further reads.
      return {
        ok: true,
        team: {
          id: t.id,
          code: t.code,
          isLeader: true,
          planningStartedAt: null,
          members: [
            { id: me.id, name: me.name, isLeader: true, me: true, ready: false },
          ],
        },
      };
    } catch (e) {
      // Code already taken (or the player joined elsewhere at the same
      // moment): try another code; if they are in a team, return it below.
      const err = e as { code?: string; cause?: { code?: string } };
      if ((err.code ?? err.cause?.code) !== "23505") throw e;
    }
    // Lost a race (code taken, or this player joined a team meanwhile):
    // forget the cached "not in a team" pointer before asking again.
    cacheDrop(`mu:${me.id}`);
    const team = await teamFor(me.id);
    if (team) return { ok: true, team };
  }
  return {
    ok: false,
    error: "Could not create a team right now. Please try again.",
  };
}

export async function joinTeam(raw: string): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first to join a team." };
  // Invite codes are the only key into a private squad, so guessing is
  // throttled hard per account: a handful of tries, then a lockout that
  // stretches the longer the attempts keep coming. A real player mistyping
  // a shared code will never hit this.
  if (!tryAction(`join:${me.id}`, 8, 10 * 60_000, 15 * 60_000, "team-code guessing"))
    return {
      ok: false,
      error: "Too many wrong codes. Wait a few minutes and try again.",
    };
  const code = cleanCode(raw);
  if (code.length !== CODE_LENGTH)
    return {
      ok: false,
      error: `Enter the ${CODE_LENGTH}-character team code your teammate shared.`,
    };
  const t = await db
    .select({ id: teams.id, code: teams.code })
    .from(teams)
    .where(eq(teams.code, code))
    .limit(1);
  if (!t.length)
    return {
      ok: false,
      error: "No team uses that code. Check the code with your teammate.",
    };
  // Read the current membership from the database, not the short-lived
  // cache, so a player who just left another team can join this one.
  cacheDrop(`mu:${me.id}`);
  const existing = await teamFor(me.id);
  if (existing) {
    if (existing.code === t[0].code) return { ok: true, team: existing };
    return {
      ok: false,
      error: "You are already in a team. Leave it first to join another.",
    };
  }
  try {
    await db
      .insert(teamMembers)
      .values({ teamId: t[0].id, userId: me.id, name: me.name });
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    if ((err.code ?? err.cause?.code) !== "23505") throw e;
  }
  cacheDrop(`mu:${me.id}`, `tr:${t[0].id}`);
  const joined = await teamFor(me.id);
  if (!joined)
    return { ok: false, error: "Could not join that team. Please try again." };
  return { ok: true, team: joined };
}

// A member leaves. If the leader leaves, the earliest-joined remaining member
// becomes leader automatically. A solo leader must disband instead.
// `expectedTeamId` (the team the button was pressed on) makes sure a request
// that arrives late never removes the player from a newer team they already
// created or joined in the meantime.
export async function leaveTeam(expectedTeamId?: string): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: true, team: null };
  if (
    typeof expectedTeamId === "string" &&
    expectedTeamId &&
    m.teamId !== expectedTeamId
  )
    return { ok: true, team: await teamFor(me.id) };
  if (m.leaderId === me.id) {
    const next = await nextMember(m.teamId, me.id);
    if (!next)
      return {
        ok: false,
        error: "You are the only player on this team. Disband the team instead.",
      };
    await db.transaction(async (tx) => {
      await tx
        .update(teams)
        .set({ leaderId: next })
        .where(and(eq(teams.id, m.teamId), eq(teams.leaderId, me.id)));
      await tx
        .update(teamMembers)
        .set({ ready: false })
        .where(
          and(eq(teamMembers.teamId, m.teamId), eq(teamMembers.userId, next)),
        );
      await tx.delete(teamMembers).where(eq(teamMembers.userId, me.id));
    });
    cacheDrop(`mu:${me.id}`, `mt:${m.teamId}`, `tr:${m.teamId}`);
    return { ok: true, team: null };
  }
  await db.delete(teamMembers).where(eq(teamMembers.userId, me.id));
  cacheDrop(`mu:${me.id}`, `tr:${m.teamId}`);
  return { ok: true, team: null };
}

// The leader disbands the team: every member is removed, along with the
// team's chat and shared planner log. Like leaveTeam, `expectedTeamId` keeps
// a late request from disbanding a newer team the leader already created.
export async function disbandTeam(expectedTeamId?: string): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: true, team: null };
  if (m.leaderId !== me.id)
    return { ok: false, error: "Only the team leader can disband the team." };
  if (
    typeof expectedTeamId === "string" &&
    expectedTeamId &&
    m.teamId !== expectedTeamId
  )
    return { ok: true, team: await teamFor(me.id) };
  // Remove everything that belonged to the team in one go: its members, its
  // chat, its shared planner log and the team itself.
  await db.transaction(async (tx) => {
    await tx.delete(messages).where(eq(messages.teamId, m.teamId));
    await tx.delete(teamPlanOps).where(eq(teamPlanOps.teamId, m.teamId));
    await tx.delete(teamMembers).where(eq(teamMembers.teamId, m.teamId));
    await tx.delete(teams).where(eq(teams.id, m.teamId));
  });
  cacheDrop(
    `mu:${me.id}`,
    `mt:${m.teamId}`,
    `tr:${m.teamId}`,
    `chat:${m.teamId}`,
  );
  return { ok: true, team: null };
}

// The leader hands leadership to another player of the same team.
export async function makeLeader(memberId: string): Promise<TeamResult> {
  const me = await viewer();
  if (!me) return { ok: false, error: "Log in first." };
  const m = await liveMembership(me.id);
  if (!m) return { ok: false, error: "You are not in a team." };
  if (m.leaderId !== me.id)
    return { ok: false, error: "Only the team leader can pass on leadership." };
  if (typeof memberId !== "string" || !memberId || memberId === me.id)
    return { ok: false, error: "Pick another player on your team." };
  const target = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(
      and(eq(teamMembers.teamId, m.teamId), eq(teamMembers.userId, memberId)),
    )
    .limit(1);
  if (!target.length)
    return { ok: false, error: "That player is not on your team." };
  await db.transaction(async (tx) => {
    await tx
      .update(teams)
      .set({ leaderId: memberId })
      .where(eq(teams.id, m.teamId));
    // Leaders do not need to mark ready, so clear any old ready flag when a
    // member is promoted.
    await tx
      .update(teamMembers)
      .set({ ready: false })
      .where(
        and(eq(teamMembers.teamId, m.teamId), eq(teamMembers.userId, memberId)),
      );
  });
  cacheDrop(`mt:${m.teamId}`, `tr:${m.teamId}`);
  return { ok: true, team: await teamFor(me.id) };
}
