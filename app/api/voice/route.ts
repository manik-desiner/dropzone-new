import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { teamMembers } from "@/lib/db/schema";

// Squad voice: a tiny in-memory signaling relay for peer-to-peer audio
// between the members of one team. The audio itself never passes through the
// server (WebRTC connects browsers directly); this endpoint only carries
// presence (who is in the voice channel) and the WebRTC offers, answers and
// ICE candidates. Lives in this server process, so it stays on this machine.

type Kind = "joined" | "left" | "offer" | "answer" | "ice" | "state";
type Signal = { seq: number; from: string; kind: Kind; data: unknown };

type VoicePeer = {
  id: string;
  userId: string;
  name: string;
  muted: boolean;
  deafened: boolean;
  last: number;
  // Last membership re-check against the DB (see the non-join branch).
  checked: number;
  out: Signal[];
};

type Room = { seq: number; peers: Map<string, VoicePeer> };

const store = globalThis as unknown as { __dropzoneVoice?: Map<string, Room> };
const rooms: Map<string, Room> = (store.__dropzoneVoice ??= new Map());

// A peer that stops polling for this long is treated as gone (tab closed,
// phone locked, connection lost).
const GONE_MS = 30_000;
// Outbox cap per peer so a stuck client cannot grow memory without bound.
const OUTBOX_MAX = 400;
const PEER_RE = /^[A-Za-z0-9_-]{8,48}$/;
const UA_RE = /^[A-Za-z0-9+/=]{16,}$/; // base64 ufrag
const KINDS = new Set(["offer", "answer", "ice"]);
const MAX_PAYLOAD = 24_000;

const fail = (error: string) => Response.json({ ok: false, error });

function push(room: Room, to: VoicePeer, from: string, kind: Kind, data: unknown) {
  room.seq += 1;
  to.out.push({ seq: room.seq, from, kind, data });
  if (to.out.length > OUTBOX_MAX) to.out.splice(0, to.out.length - OUTBOX_MAX);
}

function broadcast(
  room: Room,
  exceptId: string,
  from: string,
  kind: Kind,
  data: unknown,
) {
  for (const p of room.peers.values()) if (p.id !== exceptId) push(room, p, from, kind, data);
}

// Drop peers that stopped polling and tell the rest they left. `exceptId`
// spares one peer: the one making this request is demonstrably alive, even
// if its last poll is older than GONE_MS (a locked phone keeps no timers).
// Pruning it here would delete the caller's own session root and branch,
// so its very next poll would end the call it just resumed.
function prune(room: Room, now: number, exceptId?: string) {
  for (const p of [...room.peers.values()]) {
    if (p.id !== exceptId && now - p.last > GONE_MS) {
      room.peers.delete(p.id);
      broadcast(room, p.id, p.id, "left", {});
    }
  }
}

// Only close the connections that the two browsers need: the SDP and ICE
// candidates as WebRTC produces them. Anything else is dropped.
function cleanSignal(kind: string, raw: unknown): { kind: "offer" | "answer" | "ice"; data: unknown } | null {
  if (!KINDS.has(kind)) return null;
  if (kind === "offer" || kind === "answer") {
    const d = raw as { sdp?: unknown; type?: unknown } | null;
    const sdp = d && typeof d.sdp === "string" ? d.sdp : "";
    if (!sdp || sdp.length > MAX_PAYLOAD || !sdp.startsWith("v=0")) return null;
    return { kind: kind as "offer" | "answer", data: { type: kind, sdp } };
  }
  // The client sends an RTCIceCandidateInit:
  // { candidate, sdpMid, sdpMLineIndex, usernameFragment }.
  const c = raw as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return null;
  const cand = typeof c.candidate === "string" ? c.candidate.slice(0, 600) : "";
  const sdpMid = typeof c.sdpMid === "string" ? c.sdpMid.slice(0, 32) : null;
  const sdpMLineIndex = typeof c.sdpMLineIndex === "number" ? c.sdpMLineIndex : null;
  if (!cand && sdpMid === null) return null;
  return {
    kind: "ice",
    data: {
      candidate: cand,
      sdpMid,
      sdpMLineIndex,
      usernameFragment:
        typeof c.usernameFragment === "string" ? c.usernameFragment.slice(0, 64) : null,
    },
  };
}

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  const me = session?.user;
  if (!me) return fail("Log in to use squad voice.");
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail("Bad request.");
  }
  const action = String(body.action ?? "");
  const teamId = String(body.team ?? "");
  const peerId = String(body.peer ?? "");
  if (!PEER_RE.test(peerId)) return fail("Bad voice session.");
  const now = Date.now();

  if (action === "join") {
    // Must be a member of the team to join its voice channel.
    const m = await db
      .select({ name: teamMembers.name })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, me.id)))
      .limit(1);
    if (!m.length) return fail("Join a squad first to use squad voice.");
    let room = rooms.get(teamId);
    if (!room) {
      room = { seq: 0, peers: new Map() };
      rooms.set(teamId, room);
    }
    prune(room, now);
    const existing = room.peers.get(peerId);
    if (existing) {
      if (existing.userId !== me.id) return fail("Bad voice session.");
      existing.last = now;
      existing.name = m[0].name;
      const others = [...room.peers.values()]
        .filter((p) => p.id !== peerId)
        .map((p) => ({ id: p.id, name: p.name, muted: p.muted, deafened: p.deafened }));
      return Response.json({ ok: true, cursor: room.seq, peers: others });
    }
    // One voice session per player: a second tab takes over from the first.
    for (const p of [...room.peers.values()]) {
      if (p.userId === me.id) {
        room.peers.delete(p.id);
        broadcast(room, p.id, p.id, "left", {});
      }
    }
    // A player may join with their mic or speaker already switched off.
    const peer: VoicePeer = {
      id: peerId,
      userId: me.id,
      name: m[0].name,
      muted: body.muted === true,
      deafened: body.deafened === true,
      last: now,
      checked: now,
      out: [],
    };
    const others = [...room.peers.values()].map((p) => ({
      id: p.id,
      name: p.name,
      muted: p.muted,
      deafened: p.deafened,
    }));
    room.peers.set(peerId, peer);
    // Existing members see the newcomer and wait for the newcomer's offer.
    for (const p of room.peers.values())
      if (p.id !== peerId)
        push(room, p, peerId, "joined", {
          name: peer.name,
          muted: peer.muted,
          deafened: peer.deafened,
        });
    return Response.json({ ok: true, cursor: room.seq, peers: others });
  }

  const room = rooms.get(teamId);
  if (!room) return fail("Voice channel is not open.");
  prune(room, now, peerId);
  const peer = room.peers.get(peerId);
  if (!peer || peer.userId !== me.id) {
    // Rooms whose members all timed out used to stay in memory forever.
    // Remove an empty room so long-running servers do not accumulate them.
    if (!room.peers.size) rooms.delete(teamId);
    return fail("Voice session ended.");
  }
  // Membership was checked at join; re-check it here so a player removed
  // from the team (or whose team was disbanded) drops out of the voice
  // room on their next request instead of lingering while they poll. The
  // client already rejoins cleanly after a refusal, and a rejoin attempt
  // fails the same way while they are not a member.
  if (now - peer.checked > 30_000) {
    const m = await db
      .select({ uid: teamMembers.userId })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, me.id)))
      .limit(1);
    peer.checked = now;
    if (!m.length) {
      room.peers.delete(peerId);
      broadcast(room, peerId, peerId, "left", {});
      if (!room.peers.size) rooms.delete(teamId);
      return fail("Voice session ended.");
    }
  }

  if (action === "poll") {
    peer.last = now;
    const after = Number(body.after);
    const since = Number.isFinite(after) ? after : 0;
    let events = peer.out.filter((e) => e.seq > since);
    // Long-poll hold: a client polling for "anything new?" otherwise burns
    // a request every couple of seconds for the whole call. Hold an empty
    // answer for up to ~1.5s so a fresh join/offer still lands quickly,
    // while an idle channel costs one request instead of several.
    if (!events.length) {
      await new Promise((r) => setTimeout(r, 1500));
      if (!rooms.get(teamId)?.peers.has(peerId)) {
        return fail("Voice session ended.");
      }
      peer.last = Date.now();
      events = peer.out.filter((e) => e.seq > since);
    }
    return Response.json({ ok: true, cursor: Math.max(room.seq, since), events });
  }

  if (action === "send") {
    peer.last = now;
    const to = room.peers.get(String(body.to ?? ""));
    if (!to || to.id === peerId) return Response.json({ ok: true });
    const sig = cleanSignal(String(body.kind ?? ""), body.data);
    if (!sig) return fail("Bad voice signal.");
    push(room, to, peerId, sig.kind, sig.data);
    return Response.json({ ok: true });
  }

  if (action === "state") {
    peer.last = now;
    peer.muted = !!body.muted;
    peer.deafened = !!body.deafened;
    broadcast(room, peerId, peerId, "state", {
      muted: peer.muted,
      deafened: peer.deafened,
    });
    return Response.json({ ok: true });
  }

  if (action === "leave") {
    room.peers.delete(peerId);
    broadcast(room, peerId, peerId, "left", {});
    if (!room.peers.size) rooms.delete(teamId);
    return Response.json({ ok: true });
  }

  return fail("Unknown voice action.");
}
