// Client-side cache of the squad the player is in, shared by the Team
// Discussion panel, the Map Planner roster and the squad voice bar. Each of
// them already asks the server for the team; remembering the last answer here
// lets the next screen show the squad (and the player's leader/member role)
// straight away, instead of waiting for one more round trip after a tap.
import type { TeamRow } from "@/app/actions";

export const squadCache: { loaded: boolean; team: TeamRow | null } = {
  loaded: false,
  team: null,
};

// Set when the server refuses Start planning after the planner was already
// opened; TeamPanel shows it the next time it mounts (back on Team
// Discussion).
export const squadFlash = { error: "" };

export function noteSquad(team: TeamRow | null) {
  squadCache.loaded = true;
  squadCache.team = team;
}

// Forget what we knew (login / logout / a different account).
export function resetSquad() {
  squadCache.loaded = false;
  squadCache.team = null;
  squadFlash.error = "";
}

// Tell every squad listener (team panel, voice bar, chat, planner roster)
// about the latest team without each of them calling the server again. Pass
// the team when it is known, or nothing to make listeners re-fetch.
export function tellSquad(team?: TeamRow | null) {
  window.dispatchEvent(
    team === undefined
      ? new Event("dz-team")
      : new CustomEvent<TeamRow | null>("dz-team", { detail: team }),
  );
}

// Read the team carried by a "dz-team" event; undefined for a plain Event
// (meaning "re-fetch").
export function teamFromEvent(e: Event): TeamRow | null | undefined {
  const detail = (e as CustomEvent<TeamRow | null | undefined>).detail;
  return detail === undefined ? undefined : detail;
}
