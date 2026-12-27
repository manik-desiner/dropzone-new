"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Crown, Eye, LogIn, Map, UserPlus, Users, X } from "lucide-react";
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
// hand leadership to another member. Non-leaders tap Ready and can open a
// view-only squad map; the leader's Start planning button unlocks once every
// other member is ready.
export default function TeamPanel({
  user,
  onLogin,
  onPlan,
}: {
  user: { id: string; name: string } | null;
  onLogin: () => void;
  // Open the Map Planner to start planning with the squad.
  onPlan: () => void;
}) {
  // undefined = still loading, null = not in a team.
  const [team, setTeam] = useState<TeamRow | null | undefined>(undefined);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  // Two-tap confirmation: which button is waiting for its second tap.
  const [arm, setArm] = useState("");
  const armTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const refresh = useCallback(async () => {
    try {
      setTeam(await getTeam());
    } catch {
      // Keep the last known state; the next poll or focus retries.
    }
  }, []);

  useEffect(() => {
    refresh();
    // Pick up teammates joining, leaving, getting ready or a new leader while
    // the page is open.
    const id = setInterval(refresh, 3000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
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
      setTeam(res.team);
      // Let squad voice know straight away that the player is (no longer) in
      // a team, so the mic controls appear or stop without waiting a poll.
      window.dispatchEvent(new Event("dz-team"));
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

  async function invite() {
    if (!user) {
      onLogin();
      return;
    }
    setJoinOpen(false);
    await run("create", createTeam);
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
    if (!team) return;
    if (await copyText(team.code)) {
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } else {
      setError("Could not copy the code. Select it and copy it by hand.");
    }
  }

  async function toggleReady() {
    if (!team) return;
    const myReady = team.members.find((m) => m.me)?.ready ?? false;
    await run("ready", () => setTeamReady(!myReady));
  }

  async function start() {
    if (await run("start", startTeamPlanning)) onPlan();
  }

  // Only the other members ("everyone") need to be ready; the leader starts.
  const waitingOn = team ? team.members.filter((m) => !m.isLeader) : [];
  const readyCount = waitingOn.filter((m) => m.ready).length;
  const everyoneReady = readyCount === waitingOn.length;
  const myReady = team?.members.find((m) => m.me)?.ready ?? false;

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
                disabled={busy === "join" || code.length !== CODE_LENGTH}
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
              <strong className="teamCodeText">{team.code}</strong>
            </div>
            <button
              type="button"
              className="outlineBtn small"
              aria-label="Copy team code"
              onClick={share}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy code"}
            </button>
          </div>
          <p className="planNote">
            Share this code with your teammates. They tap “Join a team” and
            enter it to join you.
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
                <Check size={17} strokeWidth={3} />{" "}
                {busy === "ready" ? "Saving…" : "Ready"}
              </button>
              <p
                className={
                  "planNote teamReadyHint" + (myReady ? " isReady" : "")
                }
              >
                {myReady
                  ? "You are ready. Tap Ready again if you need more time."
                  : "Tap Ready when you are set. The team leader can start planning once everyone is ready."}
              </p>
              {/* Members follow the leader's plan live, without editing tools. */}
              <button
                type="button"
                className="outlineBtn teamViewBtn"
                disabled={!!busy}
                onClick={onPlan}
              >
                <Eye size={17} /> View squad map
              </button>
            </>
          )}

          <div className="teamFoot">
            {team.isLeader ? (
              <>
                <p className="planNote teamHint">
                  {team.members.length > 1
                    ? "You are the team leader. You can give leadership to another player from the list above, or disband the team."
                    : "You are the team leader. Share the code above to invite teammates, or disband the team any time."}
                </p>
                <button
                  type="button"
                  className={
                    "chip teamDanger" + (arm === "disband" ? " armed" : "")
                  }
                  disabled={!!busy}
                  onClick={() =>
                    confirmTap("disband", () => {
                      run("disband", disbandTeam);
                    })
                  }
                >
                  <X size={14} />
                  {arm === "disband" ? "Tap again to disband" : "Disband team"}
                </button>
              </>
            ) : (
              <>
                <p className="planNote teamHint">
                  You are a member of this team. The leader can give leadership
                  to another player from the list above.
                </p>
                <button
                  type="button"
                  className={
                    "chip teamDanger" + (arm === "leave" ? " armed" : "")
                  }
                  disabled={!!busy}
                  onClick={() =>
                    confirmTap("leave", () => {
                      run("leave", leaveTeam);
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
