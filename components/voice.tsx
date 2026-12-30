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
  Volume2,
  VolumeX,
} from "lucide-react";
import { getTeam, type TeamRow } from "@/app/actions";
import { noteSquad, teamFromEvent } from "@/lib/squadState";
import { getMicrophoneStream, setSpeakerOutput } from "@/lib/voice-media";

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
  micOn: boolean;
  speakerOn: boolean;
  micStarting: boolean;
  buddies: VoiceBuddy[];
  toggleMic: () => void;
  toggleSpeaker: () => void;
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
  remoteStream: MediaStream | null;
};

// stream is null while the mic is off: turning the mic off releases the
// capture tracks instead of merely silencing them.
type Session = { team: string; peer: string; stream: MediaStream | null };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access was blocked. Allow the microphone for this site in your browser and tap Mic again.";
  if (name === "NotFoundError")
    return "No microphone was found. Plug one in or check your device settings and tap Mic again.";
  return "Could not turn the microphone on. Check your device settings and tap Mic again.";
}

// Data-light, echo-safe audio encoding for every peer connection.
//  - maxBitrate caps the upload: speech at 24 kbps Opus is clear and costs
//    roughly 11 MB/hour instead of the 40-70 MB/hour of an untuned stream.
//  - DTX (discontinuous transmission) sends almost nothing during silence
//    instead of a constant packet stream, which is where most of the data
//    savings come from on a normal call.
//  - stereo off, inband FEC on: a lost packet is repaired locally instead
//    of counting against the data budget with a retransmission.
function tuneAudio(pc: RTCPeerConnection) {
  for (const tx of pc.getTransceivers()) {
    if (tx.receiver.track?.kind !== "audio" && tx.sender.track?.kind !== "audio")
      continue;
    const params = tx.sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    const enc = params.encodings[0];
    enc.maxBitrate = 24_000;
    params.degradationPreference = "maintain-framerate";
    // Sender parameters are set on the sender; codec parameters (DTX/FEC)
    // ride along in SDP. Both APIs are newer, so every call is guarded —
    // a browser that rejects them simply keeps its defaults.
    try {
      tx.sender.setParameters(params).catch(() => {});
    } catch {
      /* older browser: defaults apply */
    }
    const codecs = (
      params as { codecs?: Array<{ mimeType: string; parameters?: Record<string, string> }> }
    ).codecs;
    for (const fmt of codecs ?? []) {
      if (/opus/i.test(fmt.mimeType)) {
        fmt.parameters = {
          ...fmt.parameters,
          usedtx: "1",
          useinbandfec: "1",
          stereo: "0",
          maxaveragebitrate: "24000",
          sprop_maxcapturerate: "16000",
          maxplaybackrate: "16000",
          cbr: "1",
        };
      }
    }
    try {
      tx.setCodecPreferences(
        (codecs ?? []).filter((f) => /opus/i.test(f.mimeType)) as RTCRtpCodec[],
      );
    } catch {
      /* codec preferences unsupported: SDP order still prefers Opus */
    }
  }
}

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
  const [micOn, setMicOnState] = useState(false);
  const [speakerOn, setSpeakerOnState] = useState(false);
  const [micStarting, setMicStarting] = useState(false);
  const [buddies, setBuddies] = useState<VoiceBuddy[]>([]);
  const statusRef = useRef<"idle" | "joining" | "live">("idle");
  const micOnRef = useRef(false);
  const speakerOnRef = useRef(false);
  const micBusyRef = useRef(false);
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
    setSpeakerOutput(c.audio, null, false);
    c.audio.remove();
  }, []);

  // Re-apply the current Mic/Speaker choices to every open connection:
  // flip each transceiver's direction, (re)attach or detach the mic track,
  // retune the encoding, and renegotiate. This is what "real voice" needs —
  // a listener must not keep an idle sender alive, and a talker who stops
  // listening must not keep pulling a receive stream. The polite side of
  // each pair offers; the other side answers via the offer handler.
  const renegotiateAll = useCallback(async () => {
    const s = session.current;
    if (!s) return;
    const direction: RTCRtpTransceiverDirection =
      micOnRef.current && speakerOnRef.current
        ? "sendrecv"
        : micOnRef.current
          ? "sendonly"
          : speakerOnRef.current
            ? "recvonly"
            : "inactive";
    for (const [pid, conn] of conns.current) {
      const tx = conn.pc
        .getTransceivers()
        .find(
          (t) =>
            t.sender.track?.kind === "audio" ||
            t.receiver.track?.kind === "audio",
        );
      if (!tx) continue;
      tx.direction = direction;
      const track = micOnRef.current
        ? (s.stream?.getAudioTracks()[0] ?? null)
        : null;
      if (tx.sender.track !== track) {
        try {
          await tx.sender.replaceTrack(track);
        } catch {
          /* connection closing */
        }
      }
      tuneAudio(conn.pc);
      try {
        const offer = await conn.pc.createOffer();
        await conn.pc.setLocalDescription(offer);
        await signal({
          action: "send",
          team: s.team,
          peer: s.peer,
          to: pid,
          kind: "offer",
          data: { type: offer.type, sdp: offer.sdp },
        });
      } catch {
        /* that teammate reconnects on their next rejoin */
      }
      if (session.current !== s) return;
    }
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
      stopStream(s?.stream ?? null);
      peersRef.current.clear();
      syncBuddies();
      micBusyRef.current = false;
      setMicStarting(false);
      micOnRef.current = false;
      speakerOnRef.current = false;
      setMicOnState(false);
      setSpeakerOnState(false);
      setPhase("idle");
      setError(message);
    },
    [closeConn, setPhase, syncBuddies],
  );

  const makeConn = useCallback((pid: string) => {
    const s = session.current!;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    // One direction only, matching this player's buttons right now:
    // mic on  -> sendonly (we talk, we do not pull a stream back),
    // listening -> recvonly (we hear, we send nothing at all),
    // both on -> sendrecv. A listener therefore uploads nothing, and a
    // talker downloads nothing — no silent packet streams in either
    // direction. Toggling a button renegotiates the direction (below).
    const direction: RTCRtpTransceiverDirection =
      micOnRef.current && speakerOnRef.current
        ? "sendrecv"
        : micOnRef.current
          ? "sendonly"
          : speakerOnRef.current
            ? "recvonly"
            : "inactive";
    const track = s.stream?.getAudioTracks()[0];
    if (track && s.stream && micOnRef.current) {
      const tx = pc.addTransceiver(track, { direction, streams: [s.stream] });
      void tx;
    } else {
      pc.addTransceiver("audio", { direction });
    }
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.setAttribute("playsinline", "");
    audio.style.display = "none";
    audio.dataset.voicePeer = pid;
    document.body.appendChild(audio);
    const conn: PeerConn = {
      pc,
      audio,
      pending: [],
      remoteSet: false,
      remoteStream: null,
    };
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
      conn.remoteStream = stream;
      // Teammate audio can arrive after the listener turned their speaker
      // off: keep the stream ready, but do not attach or play it until the
      // speaker is switched back on.
      if (!speakerOnRef.current) return;
      const playing = setSpeakerOutput(audio, stream, true);
      if (playing) {
        void playing.catch(() => {
          if (speakerOnRef.current) setError(AUDIO_BLOCKED);
        });
      }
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
        } else if (conn.pc.signalingState !== "stable") {
          // A rejoin offer on a connection that never finished its first
          // negotiation: restart the pair cleanly instead of dropping it.
          closeConn(pid);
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
          tuneAudio(conn.pc);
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

  // The server forgot this peer (it prunes peers that stop polling while a
  // phone is locked, the tab is backgrounded, or the connection drops):
  // join again with the same peer id and mic/speaker choices, then carry on.
  // Keeping the peer id means this rejoins instead of looking like a second
  // device taking you over, and the cursor restarts so no event is replayed.
  const rejoin = useCallback(
    async (s: Session): Promise<boolean> => {
      const res = await signal({
        action: "join",
        team: s.team,
        peer: s.peer,
        muted: !micOnRef.current,
        deafened: !speakerOnRef.current,
      });
      if (!res.ok || session.current !== s) return false;
      cursor.current = Number(res.cursor) || 0;
      const others = (res.peers ?? []) as {
        id: string;
        name: string;
        muted: boolean;
        deafened: boolean;
      }[];
      // Fresh peer list: connections to peers the server no longer lists are
      // dropped, the rest are re-offered below so audio resumes.
      for (const pid of [...conns.current.keys()]) {
        if (!others.some((p) => p.id === pid)) closeConn(pid);
      }
      peersRef.current.clear();
      for (const p of others) {
        addBuddy(p.id, "connecting", p.name, p.muted, p.deafened);
      }
      for (const p of others) {
        let conn = conns.current.get(p.id);
        if (!conn) conn = makeConn(p.id);
        try {
          const offer = await conn.pc.createOffer();
          await conn.pc.setLocalDescription(offer);
          tuneAudio(conn.pc);
          await signal({
            action: "send",
            team: s.team,
            peer: s.peer,
            to: p.id,
            kind: "offer",
            data: { type: offer.type, sdp: offer.sdp },
          });
        } catch {
          /* that teammate will show as "connecting…" until they rejoin */
        }
        if (session.current !== s) return false;
      }
      return true;
    },
    [addBuddy, closeConn, makeConn],
  );

  const pollLoop = useCallback(
    async (run: number) => {
      let fails = 0;
      let rejoins = 0;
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
              "Squad voice lost its connection. Tap Mic or Speaker to start again.",
            );
            return;
          }
          await sleep(900);
          continue;
        }
        if (run !== runRef.current || !session.current) return;
        if (!res.ok) {
          // A rejected poll used to hang up the call. The usual cause is
          // benign — the server pruned this peer while the phone was locked
          // or backgrounded — so rejoin once with the same mic/speaker state
          // and keep talking instead of ending the voice session.
          rejoins += 1;
          if (rejoins > 3) {
            stopLocal(
              "Squad voice ended. Tap Mic or Speaker to start again.",
            );
            return;
          }
          let back = false;
          try {
            back = await rejoin(s);
          } catch {
            back = false;
          }
          if (run !== runRef.current || session.current !== s) return;
          if (!back) {
            stopLocal(
              "Squad voice ended. Tap Mic or Speaker to start again.",
            );
            return;
          }
          continue;
        }
        rejoins = 0;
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
        // Signaling polls are presence + setup only. Events (joined/left/
        // offer/answer/ICE) arrive in bursts; polling every ~2s instead of
        // every 350ms cuts idle data roughly six-fold, and the server now
        // holds an empty poll briefly so a join still feels instant.
        await sleep(events.length ? 250 : 2000);
      }
    },
    [handleEvent, rejoin, stopLocal],
  );

  const sendState = useCallback(
    (s: Session, mic: boolean, speaker: boolean) => {
      void signal({
        action: "state",
        team: s.team,
        peer: s.peer,
        muted: !mic,
        deafened: !speaker,
      }).catch(() => {});
    },
    [],
  );

  // Mic and Speaker are the only call controls. Either one starts squad voice
  // when idle (Mic joins with both on; Speaker joins as a listener), and each
  // one actually stops its own capture/playback when switched off. Switching
  // both off leaves the channel.
  const startVoice = useCallback(
    (withMic: boolean, withSpeaker: boolean) => {
      if (statusRef.current !== "idle" || !userIdRef.current) return;
      setError("");
      if (
        withMic &&
        (typeof navigator === "undefined" ||
          !navigator.mediaDevices?.getUserMedia)
      ) {
        setError(
          "Voice needs a microphone and a secure (https) connection. Open the app over https and try again.",
        );
        return;
      }
      const run = ++runRef.current;
      setPhase("joining");
      void (async () => {
        let stream: MediaStream | null = null;
        if (withMic) {
          try {
            // Asked for straight from the tap so the browser shows the
            // microphone permission prompt and allows incoming audio to play.
            // Speech-only capture with enforced echo cancelling (see
            // getMicrophoneStream) — this is what stops the loud echo loop.
            stream = await getMicrophoneStream((c) =>
              navigator.mediaDevices.getUserMedia(c),
            );
          } catch (e) {
            if (run !== runRef.current) return;
            setPhase("idle");
            setError(micErrorMessage(e));
            return;
          }
          if (run !== runRef.current) {
            stopStream(stream);
            return;
          }
        }
        try {
          const team = await getTeam();
          if (run !== runRef.current) {
            stopStream(stream);
            return;
          }
          if (!team) {
            stopStream(stream);
            setPhase("idle");
            setError("Join a squad first to use squad voice.");
            return;
          }
          const peer = randomId();
          const res = await signal({
            action: "join",
            team: team.id,
            peer,
            muted: !withMic,
            deafened: !withSpeaker,
          });
          if (run !== runRef.current) {
            stopStream(stream);
            if (res.ok) {
              void signal(
                { action: "leave", team: team.id, peer },
                true,
              ).catch(() => {});
            }
            return;
          }
          if (!res.ok) {
            stopStream(stream);
            setPhase("idle");
            setError(res.error || "Could not start squad voice.");
            return;
          }
          session.current = { team: team.id, peer, stream };
          micOnRef.current = withMic;
          speakerOnRef.current = withSpeaker;
          setMicOnState(withMic);
          setSpeakerOnState(withSpeaker);
          cursor.current = Number(res.cursor) || 0;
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
          // in the voice channel. They answer and both sides start sending
          // audio; a listener's audio m-line is recvonly until its mic is on.
          for (const p of others) {
            const conn = makeConn(p.id);
            try {
              const offer = await conn.pc.createOffer();
              await conn.pc.setLocalDescription(offer);
              tuneAudio(conn.pc);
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
          if (run !== runRef.current || !session.current) return;
          setPhase("live");
          void pollLoop(run);
        } catch {
          stopStream(stream);
          if (run !== runRef.current) return;
          stopLocal(
            "Could not reach squad voice. Check your connection and try again.",
          );
        }
      })();
    },
    [addBuddy, closeConn, makeConn, pollLoop, setPhase, stopLocal],
  );

  const toggleMic = useCallback(() => {
    if (statusRef.current === "joining" || micBusyRef.current) return;
    if (statusRef.current === "idle") {
      startVoice(true, true);
      return;
    }
    const s = session.current;
    if (!s) return;

    if (micOnRef.current) {
      // Turn the mic off for real: stop the capture so the browser releases
      // it, then renegotiate every connection to not-send. Stopping the
      // track stops the packets, which is both the echo fix and the
      // biggest data saving while you are muted.
      const outgoing = s.stream;
      s.stream = null;
      micOnRef.current = false;
      setMicOnState(false);
      stopStream(outgoing);
      setError("");
      if (!speakerOnRef.current) {
        stopLocal();
        return;
      }
      sendState(s, false, true);
      void renegotiateAll();
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError(
        "Voice needs a microphone and a secure (https) connection. Open the app over https and try again.",
      );
      return;
    }
    const run = runRef.current;
    micBusyRef.current = true;
    setMicStarting(true);
    void (async () => {
      let stream: MediaStream;
      try {
        stream = await getMicrophoneStream((c) =>
          navigator.mediaDevices.getUserMedia(c),
        );
      } catch (e) {
        if (run === runRef.current && session.current === s) {
          micBusyRef.current = false;
          setMicStarting(false);
          setError(micErrorMessage(e));
        }
        return;
      }
      if (run !== runRef.current || session.current !== s) {
        stopStream(stream);
        return;
      }
      const track = stream.getAudioTracks()[0];
      if (!track) {
        stopStream(stream);
        micBusyRef.current = false;
        setMicStarting(false);
        setError("Could not turn the microphone on. Check your device settings and tap Mic again.");
        return;
      }
      if (run !== runRef.current || session.current !== s) {
        stopStream(stream);
        return;
      }
      s.stream = stream;
      micOnRef.current = true;
      setMicOnState(true);
      micBusyRef.current = false;
      setMicStarting(false);
      setError("");
      sendState(s, true, speakerOnRef.current);
      // Connections were sendrecv/recvonly before; flip them to the new
      // mic-on direction and renegotiate so the track actually flows.
      void renegotiateAll();
    })();
  }, [renegotiateAll, sendState, startVoice, stopLocal]);

  const toggleSpeaker = useCallback(() => {
    if (statusRef.current === "joining") return;
    if (statusRef.current === "idle") {
      // Speaker alone starts a listen-only session; the mic stays off.
      startVoice(false, true);
      return;
    }
    const s = session.current;
    if (!s) return;
    const next = !speakerOnRef.current;
    speakerOnRef.current = next;
    setSpeakerOnState(next);
    if (!next) {
      // Turn the speaker off for real: pause playback and detach every remote
      // stream instead of leaving a muted audio element running.
      for (const c of conns.current.values()) {
        setSpeakerOutput(c.audio, null, false);
      }
      setError((prev) => (prev === AUDIO_BLOCKED ? "" : prev));
      if (!micOnRef.current) {
        stopLocal();
        return;
      }
    } else {
      setError((prev) => (prev === AUDIO_BLOCKED ? "" : prev));
      for (const c of conns.current.values()) {
        const playing = setSpeakerOutput(c.audio, c.remoteStream, true);
        if (!playing) continue;
        // Turning the speaker on is a user tap, so playback should be
        // allowed even if autoplay had left the element paused.
        void playing
          .then(() => {
            if (speakerOnRef.current)
              setError((prev) => (prev === AUDIO_BLOCKED ? "" : prev));
          })
          .catch(() => {
            if (speakerOnRef.current) setError(AUDIO_BLOCKED);
          });
      }
    }
    sendState(s, micOnRef.current, next);
    // Speaker off must also stop pulling audio (recvonly -> the direction
    // for mic-only/sendonly), and speaker on must resume it. Renegotiating
    // here is what makes Speaker a real bandwidth switch, not just a
    // local mute.
    void renegotiateAll();
  }, [renegotiateAll, sendState, startVoice, stopLocal]);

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
    let fetching = false;
    const apply = (t: TeamRow | null) => {
      if (!alive) return;
      noteSquad(t);
      setInTeam(!!t);
      const live = session.current;
      if (live && live.team !== (t?.id ?? "")) {
        stopLocal(
          t ? "Squad voice stopped because your squad changed." : "You left the squad, so squad voice ended.",
        );
      }
    };
    const refresh = async () => {
      if (fetching) return;
      fetching = true;
      try {
        apply(await getTeam());
      } catch {
        /* keep the last known state; the next poll retries */
      } finally {
        fetching = false;
      }
    };
    // Another screen (team panel, planner roster, leadership handover) may
    // already know the latest team: use it instead of asking again.
    const onTeam = (e: Event) => {
      const t = teamFromEvent(e);
      if (t === undefined) refresh();
      else apply(t);
    };
    refresh();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 8000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("dz-team", onTeam);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dz-team", onTeam);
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
        if (c) setSpeakerOutput(c.audio, null, false);
        c?.audio.remove();
      }
      stopStream(session.current?.stream ?? null);
      session.current = null;
    },
    [],
  );

  const value = useMemo<Ctx>(
    () => ({
      inTeam,
      status,
      error,
      micOn,
      speakerOn,
      micStarting,
      buddies,
      toggleMic,
      toggleSpeaker,
    }),
    [
      inTeam,
      status,
      error,
      micOn,
      speakerOn,
      micStarting,
      buddies,
      toggleMic,
      toggleSpeaker,
    ],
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
            ? "Starting squad voice…"
            : "Mic starts voice with your mic and speaker on. Speaker starts listen-only. Turn both off to leave."}
        </p>
      )}

      {/* No separate join/leave button: these two switches are squad voice.
          Off before starting, and clicking one starts the call or swaps in
          the real microphone or speaker. */}
      <div className="voiceBar">
        <div className="voiceCtl" role="group" aria-label="Mic and speaker">
          <button
            type="button"
            className={"voiceBtn " + (v.micOn ? "on" : "off")}
            aria-pressed={v.micOn}
            aria-label={
              v.micStarting
                ? "Turning microphone on"
                : v.micOn
                  ? "Turn microphone off"
                  : "Turn microphone on"
            }
            title={
              v.micStarting
                ? "Turning microphone on…"
                : v.micOn
                  ? "Microphone is on — click to turn it off"
                  : "Microphone is off — click to turn it on"
            }
            disabled={joining || v.micStarting}
            onClick={v.toggleMic}
          >
            {v.micOn ? <Mic size={17} /> : <MicOff size={17} />}
            <span className="voiceBtnLabel">Mic</span>
            <span className="voiceState">
              {v.micStarting ? "…" : v.micOn ? "On" : "Off"}
            </span>
          </button>
          <button
            type="button"
            className={"voiceBtn " + (v.speakerOn ? "on" : "off")}
            aria-pressed={v.speakerOn}
            aria-label={
              v.speakerOn ? "Turn speaker off" : "Turn speaker on"
            }
            title={
              v.speakerOn
                ? "Speaker is on — click to turn it off"
                : live
                  ? "Speaker is off — click to turn it on"
                  : "Turn speaker on and start listen-only squad voice"
            }
            disabled={joining}
            onClick={v.toggleSpeaker}
          >
            {v.speakerOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
            <span className="voiceBtnLabel">Speaker</span>
            <span className="voiceState">{v.speakerOn ? "On" : "Off"}</span>
          </button>
        </div>
      </div>

      {live && (
        <div
          className="voiceLiveState"
          role="status"
          aria-label="In-call voice status"
        >
          <span className={v.micOn ? "on" : "off"}>
            {v.micOn ? <Mic size={13} /> : <MicOff size={13} />}
            {v.micOn
              ? "Mic live — squad can hear you"
              : "Mic off — squad can't hear you"}
          </span>
          <span className={v.speakerOn ? "on" : "off"}>
            {v.speakerOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
            {v.speakerOn
              ? "Speaker on — you can hear your squad"
              : "Speaker off — you can't hear your squad"}
          </span>
        </div>
      )}

      {live && (
        <>
          <ul className="voicePeers" aria-label="Players in voice">
            <li>
              <span className="voiceDot on" aria-hidden="true" />
              <strong>You</strong>
              {!v.micOn && (
                <span className="voiceTag">
                  <MicOff size={12} /> mic off
                </span>
              )}
              {!v.speakerOn && (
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
