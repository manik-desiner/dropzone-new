"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AudioLines,
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { getTeam } from "@/app/actions";
import { setMicrophoneMuted, setSpeakerMuted } from "@/lib/voice-media";

// Squad voice: live audio between the members of the player's team, like a
// small Discord voice channel. Each browser captures the microphone and opens
// one peer-to-peer WebRTC audio connection (RTCPeerConnection) to every other
// member who is in the voice channel; the sound travels directly between the
// browsers. The server only relays who is present and the connection setup
// messages (see app/api/voice/route.ts).

type VoiceUser = { id: string; name: string } | null;

export type VoiceBuddy = {
  id: string;
  name: string;
  state: "connecting" | "live" | "failed";
  muted: boolean;
  deafened: boolean;
};

type Ctx = {
  inTeam: boolean;
  status: "idle" | "joining" | "live";
  error: string;
  muted: boolean;
  deafened: boolean;
  buddies: VoiceBuddy[];
  join: () => void;
  leave: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
};

const VoiceContext = createContext<Ctx | null>(null);

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
      ],
    },
  ],
};

const AUDIO_BLOCKED =
  "Your browser blocked incoming voice audio. Tap Speaker off and on again to allow sound.";

type PeerConn = {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  pending: RTCIceCandidateInit[];
  remoteSet: boolean;
};

type Session = { team: string; peer: string; stream: MediaStream };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function randomId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 20);
}

async function signal(
  body: Record<string, unknown>,
  keepalive = false,
): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  const res = await fetch("/api/voice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    keepalive,
  });
  if (!res.ok) return { ok: false, error: "Squad voice is not reachable right now." };
  return (await res.json()) as { ok: boolean; error?: string };
}

export function VoiceProvider({
  user,
  children,
}: {
  user: VoiceUser;
  children: React.ReactNode;
}) {
  const [inTeam, setInTeam] = useState(false);
  const [status, setStatus] = useState<"idle" | "joining" | "live">("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [buddies, setBuddies] = useState<VoiceBuddy[]>([]);
  const statusRef = useRef<"idle" | "joining" | "live">("idle");
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const session = useRef<Session | null>(null);
  const conns = useRef(new Map<string, PeerConn>());
  const earlyIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const peersRef = useRef(new Map<string, VoiceBuddy>());
  const cursor = useRef(0);
  const runRef = useRef(0);
  const userIdRef = useRef(user?.id ?? "");

  const setPhase = useCallback((p: "idle" | "joining" | "live") => {
    statusRef.current = p;
    setStatus(p);
  }, []);

  const syncBuddies = useCallback(() => {
    setBuddies([...peersRef.current.values()]);
  }, []);

  const addBuddy = useCallback(
    (
      id: string,
      state: VoiceBuddy["state"],
      name?: string,
      m?: boolean,
      d?: boolean,
    ) => {
      const prev = peersRef.current.get(id);
      peersRef.current.set(id, {
        id,
        name: name || prev?.name || "Teammate",
        state,
        muted: m ?? prev?.muted ?? false,
        deafened: d ?? prev?.deafened ?? false,
      });
      syncBuddies();
    },
    [syncBuddies],
  );

  const closeConn = useCallback((pid: string) => {
    const c = conns.current.get(pid);
    if (!c) return;
    conns.current.delete(pid);
    c.pc.onicecandidate = null;
    c.pc.ontrack = null;
    c.pc.onconnectionstatechange = null;
    try {
      c.pc.close();
    } catch {
      /* already closed */
    }
    c.audio.srcObject = null;
    c.audio.remove();
  }, []);

  // End the voice session locally and tell the squad.
  const stopLocal = useCallback(
    (message = "") => {
      runRef.current += 1;
      const s = session.current;
      session.current = null;
      if (s) {
        void signal({ action: "leave", team: s.team, peer: s.peer }, true).catch(
          () => {},
        );
      }
      for (const pid of [...conns.current.keys()]) closeConn(pid);
      earlyIce.current.clear();
      s?.stream.getTracks().forEach((t) => t.stop());
      peersRef.current.clear();
      syncBuddies();
      mutedRef.current = false;
      deafenedRef.current = false;
      setMuted(false);
      setDeafened(false);
      setPhase("idle");
      setError(message);
    },
    [closeConn, setPhase, syncBuddies],
  );

  const makeConn = useCallback((pid: string) => {
    const s = session.current!;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    for (const t of s.stream.getTracks()) pc.addTrack(t, s.stream);
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.setAttribute("playsinline", "");
    setSpeakerMuted(audio, deafenedRef.current);
    audio.style.display = "none";
    audio.dataset.voicePeer = pid;
    document.body.appendChild(audio);
    const conn: PeerConn = { pc, audio, pending: [], remoteSet: false };
    conns.current.set(pid, conn);
    pc.onicecandidate = (e) => {
      if (!e.candidate || conns.current.get(pid) !== conn) return;
      void signal({
        action: "send",
        team: s.team,
        peer: s.peer,
        to: pid,
        kind: "ice",
        data: e.candidate.toJSON(),
      }).catch(() => {});
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      if (audio.srcObject !== stream) audio.srcObject = stream;
      // Re-apply the current speaker choice: a teammate's audio may arrive
      // after the listener already switched their speaker off (or back on).
      setSpeakerMuted(audio, deafenedRef.current);
      void audio.play().catch(() => {
        if (!deafenedRef.current) setError(AUDIO_BLOCKED);
      });
    };
    pc.onconnectionstatechange = () => {
      if (conns.current.get(pid) !== conn) return;
      const st = pc.connectionState;
      if (st === "connected") addBuddy(pid, "live");
      else if (st === "failed" || st === "closed") addBuddy(pid, "failed");
      else addBuddy(pid, "connecting");
    };
    return conn;
  }, [addBuddy]);

  const flushIce = useCallback(async (pid: string, conn: PeerConn) => {
    const queued = [
      ...(earlyIce.current.get(pid) ?? []),
      ...conn.pending,
    ];
    earlyIce.current.delete(pid);
    conn.pending = [];
    for (const c of queued) {
      try {
        await conn.pc.addIceCandidate(c);
      } catch {
        /* candidate for an old connection: ignore */
      }
    }
  }, []);

  const handleEvent = useCallback(
    async (ev: {
      from: string;
      kind: string;
      data: Record<string, unknown>;
    }) => {
      const s = session.current;
      if (!s || ev.from === s.peer) return;
      const pid = ev.from;
      if (ev.kind === "joined") {
        if (!peersRef.current.has(pid))
          addBuddy(
            pid,
            "connecting",
            String(ev.data?.name ?? "Teammate"),
            !!ev.data?.muted,
            !!ev.data?.deafened,
          );
        return;
      }
      if (ev.kind === "left") {
        closeConn(pid);
        earlyIce.current.delete(pid);
        peersRef.current.delete(pid);
        syncBuddies();
        return;
      }
      if (ev.kind === "state") {
        const prev = peersRef.current.get(pid);
        if (prev)
          addBuddy(
            pid,
            prev.state,
            prev.name,
            !!ev.data?.muted,
            !!ev.data?.deafened,
          );
        return;
      }
      if (ev.kind === "ice") {
        const cand = ev.data as RTCIceCandidateInit;
        const conn = conns.current.get(pid);
        if (!conn || !conn.remoteSet) {
          const q = earlyIce.current.get(pid) ?? [];
          q.push(cand);
          earlyIce.current.set(pid, q);
          return;
        }
        try {
          await conn.pc.addIceCandidate(cand);
        } catch {
          /* ignore late candidate */
        }
        return;
      }
      if (ev.kind === "offer") {
        let conn = conns.current.get(pid);
        if (!conn) {
          if (!peersRef.current.has(pid)) addBuddy(pid, "connecting");
          conn = makeConn(pid);
        }
        try {
          await conn.pc.setRemoteDescription({
            type: "offer",
            sdp: String(ev.data?.sdp ?? ""),
          });
          conn.remoteSet = true;
          await flushIce(pid, conn);
          const answer = await conn.pc.createAnswer();
          await conn.pc.setLocalDescription(answer);
          await signal({
            action: "send",
            team: s.team,
            peer: s.peer,
            to: pid,
            kind: "answer",
            data: { type: answer.type, sdp: answer.sdp },
          });
        } catch {
          /* a failed negotiation shows as "connecting…" on the squad list */
        }
        return;
      }
      if (ev.kind === "answer") {
        const conn = conns.current.get(pid);
        if (!conn || conn.pc.signalingState !== "have-local-offer") return;
        try {
          await conn.pc.setRemoteDescription({
            type: "answer",
            sdp: String(ev.data?.sdp ?? ""),
          });
          conn.remoteSet = true;
          await flushIce(pid, conn);
        } catch {
          /* ignore */
        }
      }
    },
    [addBuddy, closeConn, flushIce, makeConn, syncBuddies],
  );

  const pollLoop = useCallback(
    async (run: number) => {
      let fails = 0;
      while (run === runRef.current && session.current) {
        const s = session.current;
        let res: Awaited<ReturnType<typeof signal>>;
        try {
          res = await signal({
            action: "poll",
            team: s.team,
            peer: s.peer,
            after: cursor.current,
          });
          fails = 0;
        } catch {
          fails += 1;
          if (fails >= 8) {
            stopLocal(
              "Squad voice lost its connection. Tap Join voice to reconnect.",
            );
            return;
          }
          await sleep(900);
          continue;
        }
        if (run !== runRef.current || !session.current) return;
        if (!res.ok) {
          stopLocal(
            "Squad voice ended. Tap Join voice to reconnect.",
          );
          return;
        }
        cursor.current = Number(res.cursor) || cursor.current;
        const events = (res.events ?? []) as {
          from: string;
          kind: string;
          data: Record<string, unknown>;
        }[];
        for (const ev of events) {
          if (run !== runRef.current || !session.current) return;
          try {
            await handleEvent(ev);
          } catch {
            /* keep the session alive even if one signal was malformed */
          }
        }
        await sleep(350);
      }
    },
    [handleEvent, stopLocal],
  );

  const join = useCallback(() => {
    if (statusRef.current !== "idle" || !userIdRef.current) return;
    setError("");
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError(
        "Voice needs a microphone and a secure (https) connection. Open the app over https and try again.",
      );
      return;
    }
    setPhase("joining");
    void (async () => {
      let stream: MediaStream;
      try {
        // Asked for straight from the tap so the browser shows the
        // microphone permission prompt and allows the incoming audio to play.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (e) {
        setPhase("idle");
        const name = (e as { name?: string })?.name ?? "";
        setError(
          name === "NotAllowedError" || name === "SecurityError"
            ? "Microphone access was blocked. Allow the microphone for this site in your browser and tap Join voice again."
            : name === "NotFoundError"
              ? "No microphone was found. Plug one in or check your device settings and try again."
              : "Could not start the microphone. Check your device settings and try again.",
        );
        return;
      }
      const stop = () => stream.getTracks().forEach((t) => t.stop());
      try {
        const team = await getTeam();
        if (!team) {
          stop();
          setPhase("idle");
          setError("Join a squad first to use squad voice.");
          return;
        }
        // The mic / speaker choices made before joining decide how the call
        // starts. A player can join with their mic already off, for example.
        const startMuted = mutedRef.current;
        const startDeafened = deafenedRef.current;
        const peer = randomId();
        const res = await signal({
          action: "join",
          team: team.id,
          peer,
          muted: startMuted,
          deafened: startDeafened,
        });
        if (!res.ok) {
          stop();
          setPhase("idle");
          setError(res.error || "Could not join squad voice.");
          return;
        }
        // A toggle may have been tapped while the join request was in flight,
        // so apply the latest choice to the real microphone before building
        // the peer connections and tell the squad if the call's start state
        // needs correcting.
        const nowMuted = mutedRef.current;
        const nowDeafened = deafenedRef.current;
        const run = ++runRef.current;
        session.current = { team: team.id, peer, stream };
        cursor.current = Number(res.cursor) || 0;
        setMicrophoneMuted(stream, nowMuted);
        if (nowMuted !== startMuted || nowDeafened !== startDeafened) {
          void signal({
            action: "state",
            team: team.id,
            peer,
            muted: nowMuted,
            deafened: nowDeafened,
          }).catch(() => {});
        }
        peersRef.current.clear();
        for (const pid of [...conns.current.keys()]) closeConn(pid);
        const others = (res.peers ?? []) as {
          id: string;
          name: string;
          muted: boolean;
          deafened: boolean;
        }[];
        for (const p of others) {
          addBuddy(p.id, "connecting", p.name, p.muted, p.deafened);
        }
        // The newcomer introduces itself: one offer to every member already
        // in the voice channel. They answer and both sides start sending audio.
        for (const p of others) {
          const conn = makeConn(p.id);
          try {
            const offer = await conn.pc.createOffer();
            await conn.pc.setLocalDescription(offer);
            await signal({
              action: "send",
              team: team.id,
              peer,
              to: p.id,
              kind: "offer",
              data: { type: offer.type, sdp: offer.sdp },
            });
          } catch {
            /* that teammate will show as "connecting…" until they rejoin */
          }
          if (run !== runRef.current) return;
        }
        setPhase("live");
        void pollLoop(run);
      } catch {
        stop();
        setPhase("idle");
        setError(
          "Could not reach squad voice. Check your connection and try again.",
        );
      }
    })();
  }, [addBuddy, closeConn, makeConn, pollLoop, setPhase]);

  const leave = useCallback(() => {
    stopLocal();
  }, [stopLocal]);

  // Mic / speaker toggles work before joining too: they set how the call will
  // start. During a call they also change the live microphone and audio.
  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    const s = session.current;
    if (!s) return;
    // Every connection sends this same local audio track, so disabling it
    // stops outgoing voice to the whole squad; re-enabling restores it.
    setMicrophoneMuted(s.stream, next);
    void signal({
      action: "state",
      team: s.team,
      peer: s.peer,
      muted: next,
      deafened: deafenedRef.current,
    }).catch(() => {});
  }, []);

  const toggleDeafen = useCallback(() => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    if (next) setError((prev) => (prev === AUDIO_BLOCKED ? "" : prev));
    const s = session.current;
    if (!s) return;
    for (const c of conns.current.values()) {
      setSpeakerMuted(c.audio, next);
      // Turning the speaker back on is a user tap, so the browser should let
      // playback resume even if autoplay had left the element paused.
      if (!next && c.audio.srcObject) {
        void c.audio
          .play()
          .then(() => {
            setError((prev) => (prev === AUDIO_BLOCKED ? "" : prev));
          })
          .catch(() => setError(AUDIO_BLOCKED));
      }
    }
    void signal({
      action: "state",
      team: s.team,
      peer: s.peer,
      muted: mutedRef.current,
      deafened: next,
    }).catch(() => {});
  }, []);

  // Who is logged in, and are they still in a squad? Voice is only offered
  // inside a squad, and it stops if the player leaves the squad or logs out.
  useEffect(() => {
    userIdRef.current = user?.id ?? "";
    if (!user?.id) {
      setInTeam(false);
      if (session.current) stopLocal();
      return;
    }
    let alive = true;
    const refresh = async () => {
      try {
        const t = await getTeam();
        if (!alive) return;
        setInTeam(!!t);
        const live = session.current;
        if (live && live.team !== (t?.id ?? "")) {
          stopLocal(
            t ? "Squad voice stopped because your squad changed." : "You left the squad, so squad voice ended.",
          );
        }
      } catch {
        /* keep the last known state; the next poll retries */
      }
    };
    refresh();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 8000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("dz-team", refresh);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dz-team", refresh);
    };
  }, [user?.id, stopLocal]);

  // Closing or reloading the tab leaves the voice channel straight away.
  useEffect(() => {
    const bye = () => {
      const s = session.current;
      if (!s || !navigator.sendBeacon) return;
      const body = JSON.stringify({ action: "leave", team: s.team, peer: s.peer });
      navigator.sendBeacon(
        "/api/voice",
        new Blob([body], { type: "application/json" }),
      );
    };
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
    };
  }, []);

  // Leaving the page for good releases the microphone.
  useEffect(
    () => () => {
      runRef.current += 1;
      for (const pid of [...conns.current.keys()]) {
        const c = conns.current.get(pid);
        conns.current.delete(pid);
        try {
          c?.pc.close();
        } catch {
          /* ignore */
        }
        c?.audio.remove();
      }
      session.current?.stream.getTracks().forEach((t) => t.stop());
      session.current = null;
    },
    [],
  );

  const value = useMemo<Ctx>(
    () => ({
      inTeam,
      status,
      error,
      muted,
      deafened,
      buddies,
      join,
      leave,
      toggleMute,
      toggleDeafen,
    }),
    [inTeam, status, error, muted, deafened, buddies, join, leave, toggleMute, toggleDeafen],
  );

  return (
    <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>
  );
}

export function useVoice(): Ctx {
  const ctx = useContext(VoiceContext);
  if (!ctx) throw new Error("useVoice must be used inside VoiceProvider");
  return ctx;
}

// The mic / speaker controls. Shown on Team Discussion, in the Map Planner's
// squad panel and in the fullscreen planner's squad chat panel. The voice
// connection itself lives in VoiceProvider, so walking between those screens
// keeps the call going.
export function VoiceBar({ compact }: { compact?: boolean }) {
  const v = useVoice();
  if (!v.inTeam) return null;
  const joining = v.status === "joining";
  const live = v.status === "live";
  const count = live ? 1 + v.buddies.length : 0;
  return (
    <div
      className={"panel voicePanel" + (compact ? " compact" : "")}
      role="group"
      aria-label="Squad voice"
    >
      <div className="discussHead">
        <p className="toolHead">
          <AudioLines size={16} /> Squad voice
          {v.status !== "idle" && (
            <span
              className="chatLive"
              title={
                live
                  ? "You are in your squad's voice channel"
                  : "Connecting to your squad's voice channel"
              }
            >
              <i aria-hidden="true" /> {live ? "Live" : "Connecting…"}
            </span>
          )}
        </p>
        {live && <span className="teamCount">{count} in voice</span>}
      </div>

      {!live && (
        <p className="planNote voiceNote">
          {joining
            ? "Connecting to your squad's voice channel…"
            : "Choose whether your mic and speaker start on or off, then join your squad's voice channel."}
        </p>
      )}

      {/* Always visible: Mic and Speaker each show On / Off, before and
          during a call. Before joining they set how the call will start. */}
      <div className="voiceBar">
        <div className="voiceCtl" role="group" aria-label="Mic and speaker">
          <button
            type="button"
            className={"voiceBtn " + (v.muted ? "off" : "on")}
            aria-pressed={!v.muted}
            aria-label={`Microphone ${v.muted ? "off" : "on"}`}
            title={
              v.muted
                ? "Microphone is off — tap to turn it on"
                : "Microphone is on — tap to turn it off"
            }
            onClick={v.toggleMute}
          >
            {v.muted ? <MicOff size={17} /> : <Mic size={17} />}
            <span className="voiceBtnLabel">Mic</span>
            <span className="voiceState">{v.muted ? "Off" : "On"}</span>
          </button>
          <button
            type="button"
            className={"voiceBtn " + (v.deafened ? "off" : "on")}
            aria-pressed={!v.deafened}
            aria-label={`Speaker ${v.deafened ? "off" : "on"}`}
            title={
              v.deafened
                ? "Speaker is off — tap to hear your squad"
                : "Speaker is on — tap to silence your squad"
            }
            onClick={v.toggleDeafen}
          >
            {v.deafened ? <VolumeX size={17} /> : <Volume2 size={17} />}
            <span className="voiceBtnLabel">Speaker</span>
            <span className="voiceState">{v.deafened ? "Off" : "On"}</span>
          </button>
        </div>
        {live ? (
          <button
            type="button"
            className="voiceLeave"
            aria-label="Leave voice"
            title="Leave voice"
            onClick={v.leave}
          >
            <PhoneOff size={16} />
            <span>Leave</span>
          </button>
        ) : (
          <button
            type="button"
            className="primary voiceJoin"
            onClick={v.join}
            disabled={joining}
          >
            <Mic size={17} />
            <span>{joining ? "Joining…" : "Join voice"}</span>
          </button>
        )}
      </div>

      {live && (
        <div
          className="voiceLiveState"
          role="status"
          aria-label="In-call voice status"
        >
          <span className={v.muted ? "off" : "on"}>
            {v.muted ? <MicOff size={13} /> : <Mic size={13} />}
            {v.muted
              ? "Mic muted — squad can't hear you"
              : "Mic live — squad can hear you"}
          </span>
          <span className={v.deafened ? "off" : "on"}>
            {v.deafened ? <VolumeX size={13} /> : <Volume2 size={13} />}
            {v.deafened
              ? "Speaker off — you can't hear your squad"
              : "Speaker on — you can hear your squad"}
          </span>
        </div>
      )}

      {live && (
        <>
          <ul className="voicePeers" aria-label="Players in voice">
            <li>
              <span className="voiceDot on" aria-hidden="true" />
              <strong>You</strong>
              {v.muted && (
                <span className="voiceTag">
                  <MicOff size={12} /> mic off
                </span>
              )}
              {v.deafened && (
                <span className="voiceTag">
                  <VolumeX size={12} /> speaker off
                </span>
              )}
            </li>
            {v.buddies.map((b) => (
              <li key={b.id}>
                <span
                  className={"voiceDot" + (b.state === "live" ? " on" : "")}
                  aria-hidden="true"
                />
                <strong>{b.name}</strong>
                {b.state === "connecting" && (
                  <span className="voiceTag voiceWait">connecting…</span>
                )}
                {b.state === "failed" && (
                  <span className="voiceTag voiceWait">could not connect</span>
                )}
                {b.muted && (
                  <span className="voiceTag">
                    <MicOff size={12} /> mic off
                  </span>
                )}
                {b.deafened && (
                  <span className="voiceTag">
                    <VolumeX size={12} /> speaker off
                  </span>
                )}
              </li>
            ))}
          </ul>
          {v.buddies.length === 0 && (
            <p className="planNote voiceNote voiceAlone">
              You are the only one in voice right now. Your squad will appear
              here as they join.
            </p>
          )}
        </>
      )}

      {v.error && (
        <p className="voiceErr" role="alert">
          {v.error}
        </p>
      )}
    </div>
  );
}
