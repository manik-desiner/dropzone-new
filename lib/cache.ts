// Small in-process cache for read-heavy server actions.
//
// Team screens poll while they are open: the posts board, the squad chat
// (every 1.5s per open member), the team roster (every 3s) and the planner
// roster. Without a cache every one of those calls went to Postgres, and five
// members watching the same team produced five identical queries. This keeps
// a recent answer in memory for a short time and lets every caller share it.
//
// Rules that keep it safe:
// - Every entry has a short time-to-live (0.7s to 10s, see callers). Live
//   data such as the shared map drawing does NOT use this cache: it has its
//   own instant feed (app/api/squad-plan).
// - Anything that changes data calls cacheDrop(...) right after the database
//   write, so the next read on this server sees the new state immediately.
// - A load that was already in flight when cacheDrop ran is not stored (it
//   may have read the old rows), and a second caller asking for the same key
//   at the same time waits for the first query instead of starting another.
// - It is per server process (like the plan feed): on Vercel each instance
//   has its own copy, and the short TTL bounds how long another instance can
//   show older data.
// - If the cache is cold or full it simply falls through to the database;
//   a cache problem can never fail a request.

type Entry = { value: unknown; expires: number };

const shared = globalThis as unknown as {
  __dzCacheStore?: Map<string, Entry>;
  __dzCacheFlights?: Map<string, Promise<unknown>>;
  __dzCacheGen?: number;
};
const store = (shared.__dzCacheStore ??= new Map<string, Entry>());
const flights = (shared.__dzCacheFlights ??= new Map<string, Promise<unknown>>());
let gen = (shared.__dzCacheGen ??= 0);

// Upper bound so a busy server cannot grow this without limit. Entries are
// tiny (a page of posts, one team roster...).
const MAX_ENTRIES = 500;

function remember(key: string, value: unknown, ttlMs: number) {
  if (store.size >= MAX_ENTRIES && !store.has(key)) {
    const now = Date.now();
    for (const [k, v] of store) if (v.expires <= now) store.delete(k);
    while (store.size >= MAX_ENTRIES) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  }
  store.set(key, { value, expires: Date.now() + ttlMs });
}

// Return the cached value for `key` if it is still fresh, otherwise run
// `load` and remember its answer for `ttlMs`. Concurrent calls for the same
// key share one `load`.
export async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
): Promise<T> {
  const hit = store.get(key);
  if (hit) {
    if (hit.expires > Date.now()) return hit.value as T;
    store.delete(key);
  }
  const startedAt = gen;
  const flightKey = `${startedAt}|${key}`;
  const pending = flights.get(flightKey);
  if (pending) return pending as Promise<T>;
  const run = (async () => {
    try {
      const value = await load();
      // Only store if nothing was invalidated while the query was running.
      if (startedAt === gen) remember(key, value, ttlMs);
      return value;
    } finally {
      flights.delete(flightKey);
    }
  })();
  flights.set(flightKey, run);
  return run;
}

// Forget every entry whose key is `prefix` or starts with `prefix` (so
// "chat:" clears all chats, "chat:<teamId>" clears one). Call after a write
// that changes what those keys return.
export function cacheDrop(...prefixes: string[]) {
  // Bumping the generation makes any query that is already on its way skip
  // storing its (possibly old) result.
  gen++;
  shared.__dzCacheGen = gen;
  for (const prefix of prefixes) {
    for (const key of [...store.keys()]) {
      if (key === prefix || key.startsWith(prefix)) store.delete(key);
    }
  }
}
