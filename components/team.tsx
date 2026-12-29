"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Crown, LogIn, Map, UserPlus, Users, X } from "lucide-react";
import {
  createTeam,
  disbandTeam,
  getTeam,
  joinTeam,
  leaveTeam,
  makeLeader,
  setTeamReady,
  startTeamPlanning,
  type TeamResult,
  type TeamRow,
} from "@/app/actions";
import {
  noteSquad,
  squadCache,
  squadFlash,
  teamFromEvent,
  tellSquad,
} from "@/lib/squadState";
import { warmPlanner } from "@/lib/knowledge";

const CODE_LENGTH = 6;

// Copy text with the async clipboard API, with a fallback for older browsers.
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

// Squad team panel on the Team Discussion screen: create a team and invite
// teammates with its code ("Invite teammates"), or join a team with a code
// ("Join a team"). Whoever creates the team is its leader, and the leader can
// hand leadership to another member. Non-leaders tap Ready and wait here:
// when the leader's Start planning lands, their planner opens on its own.
export default function TeamPanel({
  user,
  onLogin,
  onPlan,
  onPlanBack,
}: {
  user: { id: string; name: string } | null;
  onLogin: () => void;
  // Open the Map Planner to start planning with the squad.
  onPlan: () => void;
  // Return to Team Discussion without handing over (used when the server
  // refuses Start planning after the planner was already opened).
  onPlanBack: () => void;
}) {
  // undefined = still loading, null = not in a team. The last known team from
  // this session is shown at once and refreshed in the background, so
  // coming back to Team Discussion never waits on a "Loading your team…".
  const [team, setTeam] = useState<TeamRow | null | undefined>(() =>
    squadCache.loaded ? squadCache.team : undefined,
  );
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(squadFlash.error);
  const [copied, setCopied] = useState(false);
  // Two-tap confirmation: which button is waiting for its second tap.
  const [arm, setArm] = useState("");
  const armTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fetching = useRef(false);
  // True while Invite teammates is waiting for the server: polls must not
  // overwrite the provisional team shown during that moment.
  const creating = useRef(false);
  // Bumped whenever fresher team data arrives from another screen (for
  // example the leadership handover that just ran while leaving the planner),
  // so a slower getTeam() that started earlier cannot put the old team back.
  const version = useRef(0);
  // Set once this screen has handed a ready teammate over to the planner, so
  // the fast watch fires its auto-open exactly once per mount.
  const autoOpened = useRef(false);

  useEffect(() => {
    squadFlash.error = "";
  }, []);

  const refresh = useCallback(async () => {
    // Never stack polls on a slow connection: the next tick or focus tries
    // again once the current request answers.
    if (fetching.current || creating.current) return;
    fetching.current = true;
    const v = version.current;
    try {
      const t = await getTeam();
      if (version.current !== v) return;
      noteSquad(t);
      setTeam(t);
    } catch {
      // Keep the last known state; the next poll or focus retries.
    } finally {
      fetching.current = false;
    }
  }, []);

  useEffect(() => {
    refresh();
    // Pick up teammates joining, leaving, getting ready or a new leader while
    // the page is open. The countdown is only read inside the tick, so a
    // ready teammate's ~1s watch below can tighten this cycle on the fly.
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 3000);
    autoOpened.current = false;
    const onFocus = () => refresh();
    const onTeam = (e: Event) => {
      // The team being created is provisional until the server answers.
      if (creating.current) return;
      const t = teamFromEvent(e);
      if (t === undefined) {
        refresh();
        return;
      }
      version.current += 1;
      noteSquad(t);
      setTeam(t);
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("dz-team", onTeam);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dz-team", onTeam);
      clearTimeout(armTimer.current);
      clearTimeout(copyTimer.current);
    };
  }, [refresh, user?.id]);

  async function run(kind: string, call: () => Promise<TeamResult>) {
    setBusy(kind);
    setError("");
    try {
      const res = await call();
      if (!res.ok) {
        setError(res.error);
        return false;
      }
      version.current += 1;
      noteSquad(res.team);
      setTeam(res.team);
      // Let squad voice and chat know straight away that the player is (no
      // longer) in a team, carrying the new team so they need no extra call.
      tellSquad(res.team);
      return true;
    } catch {
      setError(
        "Could not reach the server. Check your connection and try again.",
      );
      return false;
    } finally {
      setBusy("");
    }
  }

  // Leaving, disbanding and handing over leadership need a second tap.
  function confirmTap(key: string, action: () => void) {
    if (arm !== key) {
      setArm(key);
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArm(""), 4000);
      return;
    }
    setArm("");
    clearTimeout(armTimer.current);
    action();
  }

  // "Invite teammates" shows the team screen straight away: the player is
  // listed as the leader while the server creates the team, and the real
  // code fills the code box the moment it answers. The controls stay
  // disabled until then, and if creating fails the Invite / Join screen
  // comes back with the reason.
  async function invite() {
    if (!user) {
      onLogin();
      return;
    }
    if (busy || team) return;
    setJoinOpen(false);
    setError("");
    setBusy("create");
    creating.current = true;
    version.current += 1;
    setTeam({
      id: "",
      code: "",
      isLeader: true,
      planningStartedAt: null,
      members: [
        { id: user.id, name: user.name, isLeader: true, me: true, ready: false },
      ],
    });
    try {
      const res = await createTeam();
      if (!res.ok) {
        setTeam(null);
        setError(res.error);
        return;
      }
      version.current += 1;
      noteSquad(res.team);
      setTeam(res.team);
      // Let squad voice and chat know straight away that the player is now
      // in a team, carrying the new team so they need no extra call.
      tellSquad(res.team);
    } catch {
      setTeam(null);
      setError(
        "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      creating.current = false;
      setBusy("");
    }
  }

  async function join() {
    if (!user) {
      onLogin();
      return;
    }
    if (await run("join", () => joinTeam(code))) {
      setCode("");
      setJoinOpen(false);
    }
  }

  async function share() {
    if (!team || !team.code) return;
    if (await copyText(team.code)) {
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } else {
      setError("Could not copy the code. Select it and copy it by hand.");
    }
  }

  // Ready flips the moment it is tapped and is put back if the server says
  // no, so the tap never waits on a round trip to show its result.
  async function toggleReady() {
    if (!team || busy) return;
    const next = !(team.members.find((m) => m.me)?.ready ?? false);
    const setMyReady = (on: boolean) =>
      setTeam((cur) =>
        cur
          ? {
              ...cur,
              members: cur.members.map((m) =>
                m.me ? { ...m, ready: on } : m,
              ),
            }
          : cur,
      );
    setMyReady(next);
    setBusy("ready");
    setError("");
    try {
      const res = await setTeamReady(next);
      if (!res.ok) {
        setMyReady(!next);
        setError(res.error);
        return;
      }
      version.current += 1;
      noteSquad(res.team);
      setTeam(res.team);
      tellSquad(res.team);
    } catch {
      setMyReady(!next);
      setError(
        "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      setBusy("");
    }
  }

  // Disbanding or leaving shows the "no team yet" screen (Invite teammates /
  // Join a team) at once; the request finishes in the background and puts
  // the team back if the server says no. `busy` stays set until the server
  // answers, so a new team cannot be created on top of a request that is
  // still on its way.
  async function dropTeam(
    call: (teamId: string) => Promise<TeamResult>,
  ) {
    if (!team || !team.code || busy) return;
    const before = team;
    setError("");
    setBusy("drop");
    version.current += 1;
    noteSquad(null);
    setTeam(null);
    tellSquad(null);
    const restore = () => {
      version.current += 1;
      noteSquad(before);
      setTeam(before);
      tellSquad(before);
    };
    try {
      const res = await call(before.id);
      if (!res.ok) {
        restore();
        setError(res.error);
      }
    } catch {
      restore();
      setError(
        "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      setBusy("");
    }
  }

  // Start planning opens the planner straight away. The server still
  // re-checks that every other member is ready; if that changed since the
  // last poll we come straight back to Team Discussion with its reason.
  async function start() {
    if (busy || !team?.code) return;
    setBusy("start");
    setError("");
    const check = startTeamPlanning();
    onPlan();
    try {
      const res = await check;
      if (!res.ok) {
        squadFlash.error = res.error;
        onPlanBack();
      } else if (res.team) {
        noteSquad(res.team);
        tellSquad(res.team);
      }
    } catch {
      /* stay in the planner; the ready check there is only a safety net */
    } finally {
      setBusy("");
    }
  }

  // Only the other members ("everyone") need to be ready; the leader starts.
  const waitingOn = team ? team.members.filter((m) => !m.isLeader) : [];
  const readyCount = waitingOn.filter((m) => m.ready).length;
  const everyoneReady = readyCount === waitingOn.length;
  const myReady = team?.members.find((m) => m.me)?.ready ?? false;
  // Members arrive in join order, so the first non-leader is next in line.
  const successor = team?.members.find((m) => !m.isLeader);

  // Auto-open: a ready non-leader is waiting for the leader, so while they
  // are ready we check the team's start stamp about once a second (only
  // while this screen is actually visible). The moment it appears we open
  // the view-only planner — no button to tap, no 3-second poll to wait out.
  // The stamp is cleared whenever anyone changes Ready, so an old stamp
  // from a finished session can never reopen the planner by itself.
  const watching =
    !!team && !team.isLeader && myReady && team.id !== "";
  const startedAt = team?.planningStartedAt ?? null;
  useEffect(() => {
    if (!watching || autoOpened.current) return;
    if (startedAt) {
      autoOpened.current = true;
      onPlan();
      return;
    }
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 1000);
    return () => clearInterval(id);
  }, [watching, startedAt, refresh, onPlan]);

  // While a non-leader is ready (or anyone hovers the leader's Start
  // button), warm the planner now — its code chunk and the starting map's
  // image and knowledge data — so the auto-open paints at once instead of
  // downloading the map while the squad is already waiting.
  useEffect(() => {
    if (!team || (!team.isLeader && !myReady)) return;
    warmPlanner("Erangel");
    const kick = () => {
      void import("./plan").catch(() => {});
    };
    if ("requestIdleCallback" in window) {
      const handle = window.requestIdleCallback(kick, { timeout: 4000 });
      return () => window.cancelIdleCallback(handle);
    }
    const t = setTimeout(kick, 1200);
    return () => clearTimeout(t);
  }, [team, myReady]);

  return (
    <div className="panel teamPanel">
      <div className="discussHead">
        <p className="toolHead">
          <Users size={16} /> Squad team
        </p>
        {team && (
          <span className="teamCount">
            {team.members.length}{" "}
            {team.members.length === 1 ? "player" : "players"}
          </span>
        )}
      </div>

      {team === undefined ? (
        <p className="planNote">Loading your team…</p>
      ) : !user ? (
        <>
          <p className="planNote">
            Play together: create a team and invite your squad with its code,
            or join your teammate’s team with the code they sent you. Log in to
            get started.
          </p>
          <button
            type="button"
            className="primary teamLogin"
            onClick={onLogin}
          >
            <LogIn size={17} /> Log in
          </button>
        </>
      ) : !team ? (
        <>
          <p className="planNote">
            Invite your squad with a team code, or join a team with the code a
            teammate sent you. Whoever creates the team is its leader.
          </p>
          <div className="teamOpts">
            <button
              type="button"
              className={"teamOpt" + (busy === "create" ? " active" : "")}
              disabled={!!busy}
              onClick={invite}
            >
              <span className="teamOptIcon">
                <UserPlus size={20} />
              </span>
              <strong>{busy === "create" ? "Creating…" : "Invite teammates"}</strong>
              <span>Create a team and share its code with your squad.</span>
            </button>
            <button
              type="button"
              className={"teamOpt" + (joinOpen ? " active" : "")}
              aria-expanded={joinOpen}
              disabled={!!busy}
              onClick={() => {
                setJoinOpen(!joinOpen);
                setError("");
              }}
            >
              <span className="teamOptIcon">
                <Users size={20} />
              </span>
              <strong>Join a team</strong>
              <span>Enter the code a teammate shared with you.</span>
            </button>
          </div>
          {joinOpen && (
            <form
              className="teamJoin"
              onSubmit={(e) => {
                e.preventDefault();
                join();
              }}
            >
              <label>
                Team code
                <input
                  value={code}
                  onChange={(e) => {
                    setCode(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, "")
                        .slice(0, CODE_LENGTH),
                    );
                    if (error) setError("");
                  }}
                  placeholder="e.g. K7M2QX"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={CODE_LENGTH}
                />
              </label>
              <button
                type="submit"
                className="primary"
                disabled={!!busy || code.length !== CODE_LENGTH}
              >
                {busy === "join" ? "Joining…" : "Join team"}
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <div className="teamCodeBox">
            <div>
              <span className="teamLabel">Team code</span>
              <strong className="teamCodeText">{team.code || "······"}</strong>
            </div>
            <button
              type="button"
              className="outlineBtn small"
              aria-label="Copy team code"
              disabled={!team.code}
              onClick={share}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy code"}
            </button>
          </div>
          <p className="planNote">
            {team.code
              ? "Share this code with your teammates. They tap “Join a team” and enter it to join you."
              : "Creating your team… your team code appears here in a moment."}
          </p>

          <ul className="teamMembers">
            {team.members.map((m) => (
              <li key={m.id} className="teamMember">
                <span className="postAvatar" aria-hidden="true">
                  {(m.name || "?").trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="teamMemberName">
                  <span className="teamMemberText">{m.name}</span>
                  {m.me && <span className="teamMe">you</span>}
                </span>
                {!m.isLeader && m.ready && (
                  <span
                    className="teamReadyMark"
                    role="img"
                    aria-label={`${m.name} is ready`}
                    title="Ready"
                  >
                    <Check size={14} strokeWidth={3} aria-hidden="true" />
                  </span>
                )}
                {m.isLeader ? (
                  <span className="teamBadge">
                    <Crown size={13} /> Leader
                  </span>
                ) : team.isLeader ? (
                  <button
                    type="button"
                    className={
                      "chip teamLeaderBtn" +
                      (arm === `leader:${m.id}` ? " armed" : "")
                    }
                    aria-label={
                      arm === `leader:${m.id}`
                        ? `Confirm giving leadership to ${m.name}`
                        : `Give leadership to ${m.name}`
                    }
                    disabled={!!busy}
                    onClick={() =>
                      confirmTap(`leader:${m.id}`, () => {
                        run("leader", () => makeLeader(m.id));
                      })
                    }
                  >
                    <Crown size={13} />
                    {arm === `leader:${m.id}`
                      ? "Tap again to confirm"
                      : "Give leadership"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>

          {team.isLeader ? (
            <>
              <button
                type="button"
                className="primary teamStart"
                disabled={!!busy || !everyoneReady}
                aria-describedby="team-ready-hint"
                onClick={start}
              >
                <Map size={17} />{" "}
                {busy === "start" ? "Starting…" : "Start planning"}
              </button>
              <p
                id="team-ready-hint"
                className={
                  "planNote teamReadyHint" + (everyoneReady ? " isReady" : "")
                }
              >
                {waitingOn.length === 0
                  ? "Share the team code to invite players. You can start whenever you are ready."
                  : everyoneReady
                    ? `All ${waitingOn.length} ${waitingOn.length === 1 ? "player is" : "players are"} ready. Start planning when you are.`
                    : `${readyCount} of ${waitingOn.length} ${waitingOn.length === 1 ? "player" : "players"} ready. Start planning unlocks when everyone is ready.`}
              </p>
            </>
          ) : (
            <>
              <button
                type="button"
                className={"teamReadyBtn" + (myReady ? " isReady" : "")}
                aria-pressed={myReady}
                disabled={!!busy}
                onClick={toggleReady}
              >
                <Check size={17} strokeWidth={3} /> Ready
              </button>
              <p
                className={
                  "planNote teamReadyHint" + (myReady ? " isReady" : "")
                }
              >
                {myReady
                  ? "You are ready. Your map opens by itself the moment the leader starts planning — tap Ready again if you need more time."
                  : "Tap Ready when you are set. Once everyone is ready, the leader starts planning and your map opens on its own."}
              </p>
            </>
          )}

          <div className="teamFoot">
            {team.isLeader ? (
              <>
                <p className="planNote teamHint">
                  {successor
                    ? `You are the team leader. If you leave, leadership passes to ${successor.name}, the next player in line. You can also give leadership from the list above or disband the team.`
                    : "You are the team leader. Share the code above to invite teammates, or disband the team any time."}
                </p>
                <div className="teamFootBtns">
                  {successor && (
                    <button
                      type="button"
                      className={
                        "chip teamDanger" + (arm === "leave" ? " armed" : "")
                      }
                      disabled={!!busy}
                      onClick={() =>
                        confirmTap("leave", () => {
                          dropTeam((tid) => leaveTeam(tid));
                        })
                      }
                    >
                      <X size={14} />
                      {arm === "leave" ? "Tap again to leave" : "Leave team"}
                    </button>
                  )}
                  <button
                    type="button"
                    className={
                      "chip teamDanger" + (arm === "disband" ? " armed" : "")
                    }
                    disabled={!!busy}
                    onClick={() =>
                      confirmTap("disband", () => {
                        dropTeam((tid) => disbandTeam(tid));
                      })
                    }
                  >
                    <X size={14} />
                    {arm === "disband"
                      ? "Tap again to disband"
                      : "Disband team"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="planNote teamHint">
                  You are a member of this team. The leader can give leadership
                  to another player from the list above. If the leader leaves,
                  the next player in line becomes leader.
                </p>
                <button
                  type="button"
                  className={
                    "chip teamDanger" + (arm === "leave" ? " armed" : "")
                  }
                  disabled={!!busy}
                  onClick={() =>
                    confirmTap("leave", () => {
                      dropTeam((tid) => leaveTeam(tid));
                    })
                  }
                >
                  <X size={14} />
                  {arm === "leave" ? "Tap again to leave" : "Leave team"}
                </button>
              </>
            )}
          </div>
        </>
      )}

      {error && <p role="alert">{error}</p>}
    </div>
  );
}
