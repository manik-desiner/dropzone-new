// Simple in-process rate limiting for sensitive actions (invite-code
// guessing, chat/post spam, plan pushes). Counts attempts per key (usually
// the caller's user id, so the limit follows the account, not just the IP).
// Logs blocked attempts to the server console for owner visibility — no
// passwords or tokens are ever logged.
//
// In-memory by design: this app runs as one server process (the squad-plan
// feed and voice rooms already work the same way). A restart clears the
// counters, which is acceptable — the goal is stopping automated guessing
// and spam, not perfect distributed accounting.

type Bucket = { hits: number[]; blockedUntil: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

function prune(now: number) {
  if (buckets.size <= MAX_KEYS) return;
  for (const [k, b] of buckets) {
    if (b.blockedUntil <= now && !b.hits.length) buckets.delete(k);
  }
}

// Record one attempt for `key`. Returns true when the caller should be
// allowed (under the limit of `max` tries per `windowMs`), false when the
// limit is already reached — in which case further tries are refused until
// `lockoutMs` after the last blocked attempt, so hammering a guessing
// endpoint just extends the attacker's own timeout. `blockLog` names the
// action in the server log when a block starts.
export function tryAction(
  key: string,
  max: number,
  windowMs: number,
  lockoutMs: number,
  blockLog?: string,
): boolean {
  const now = Date.now();
  prune(now);
  let b = buckets.get(key);
  if (!b) {
    b = { hits: [], blockedUntil: 0 };
    buckets.set(key, b);
  }
  if (b.blockedUntil > now) {
    b.blockedUntil = now + lockoutMs;
    return false;
  }
  b.hits = b.hits.filter((t) => now - t < windowMs);
  if (b.hits.length >= max) {
    b.blockedUntil = now + lockoutMs;
    b.hits = [];
    if (blockLog) {
      console.warn(`[security] rate-limit block: ${blockLog} (key redacted)`);
    }
    return false;
  }
  b.hits.push(now);
  return true;
}

// Sliding-window limiter for fast authenticated loops (plan pushes): true
// while the caller has fewer than `max` accepted calls in the last
// `windowMs`. Refused calls are NOT recorded and do not extend anything, so
// a client that pauses recovers as soon as its old calls age out (unlike
// tryAction, whose lockout stretches on every further attempt — wrong for
// a live stream that keeps sending while a leader draws).
export function rateOk(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  prune(now);
  let b = buckets.get(key);
  if (!b) {
    b = { hits: [], blockedUntil: 0 };
    buckets.set(key, b);
  }
  b.hits = b.hits.filter((t) => now - t < windowMs);
  if (b.hits.length >= max) return false;
  b.hits.push(now);
  return true;
}
