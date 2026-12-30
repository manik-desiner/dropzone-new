// In-process wake-up for the live squad-plan feed (app/api/squad-plan).
// pushSquadOps (app/actions.ts) calls notifyPlan(teamId) the moment a mark
// is stored, so viewers' held feed requests return immediately instead of
// waiting out a poll interval. Purely an optimisation: the feed route also
// re-checks the database on a short timer, so it stays correct when the
// writer and readers run in different processes.

const waiters = (globalThis as unknown as {
  __dropzonePlanFeed?: Map<string, Set<() => void>>;
}).__dropzonePlanFeed ??= new Map<string, Set<() => void>>();

export function notifyPlan(teamId: string) {
  const set = waiters.get(teamId);
  if (!set) return;
  waiters.delete(teamId);
  for (const wake of set) wake();
}

// Resolve as soon as notifyPlan(teamId) fires, or after `ms` at the latest.
export function waitPlan(teamId: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let set = waiters.get(teamId);
    if (!set) {
      set = new Set();
      waiters.set(teamId, set);
    }
    const finish = () => {
      set.delete(wake);
      // Drop empty team entries so the map does not keep a key per team
      // that ever opened the planner.
      if (!set.size && waiters.get(teamId) === set) waiters.delete(teamId);
      resolve();
    };
    const wake = () => {
      clearTimeout(timer);
      finish();
    };
    const timer = setTimeout(finish, ms);
    set.add(wake);
  });
}
