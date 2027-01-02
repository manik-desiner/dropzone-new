"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Editor from "./editor";
import { useHub } from "./hub";
import { history, save } from "@/app/actions";
import { Entry, Work, fresh, load, tidy, maps } from "@/lib/work";

// One route for each tool screen that uses the shared Editor: Map Planner
// (/planner, kind 0), Stat Tracker (/stats, 1), Replay Review (/replay, 2)
// and Team Discussion (/team, 3).
//
// Query parameters:
//   ?open=<saved id>  reopen a saved item from My Library
//   ?map=<Map name>   start the Map Planner on that map (from /maps)
export default function EditorPage({ kind }: { kind: 0 | 1 | 2 | 3 }) {
  return (
    <Suspense fallback={null}>
      <EditorInner kind={kind} />
    </Suspense>
  );
}

function EditorInner({ kind }: { kind: 0 | 1 | 2 | 3 }) {
  const hub = useHub();
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("open");
  const mapParam = params.get("map");

  const [work, edit] = useState<Work>(() => {
    const w = fresh(kind);
    if (
      kind === 0 &&
      mapParam &&
      (maps as readonly string[]).includes(mapParam)
    ) {
      w.map = mapParam;
    }
    return w;
  });
  const [id, identify] = useState<string | undefined>(undefined);
  const [rows, store] = useState<Entry[]>([]);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  // The ?open=<id> entry already loaded, so later session refreshes never
  // overwrite the player's edits with the saved copy again.
  const applied = useRef<string | null>(null);

  // Load the player's saved work: the Stat Tracker uses it for averages, and
  // ?open=<id> fills the editor with that saved plan/entry.
  useEffect(() => {
    if (!hub.user) {
      store([]);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const list = await history();
        if (!alive) return;
        store(list);
        if (openId && applied.current !== openId) {
          applied.current = openId;
          const row = list.find((r) => r.id === openId);
          if (row && row.data.kind === kind) {
            edit(load(row.data));
            identify(row.id);
          }
        }
      } catch {
        /* keep what is shown; saving reports connection problems */
      }
    })();
    return () => {
      alive = false;
    };
  }, [hub.user, openId, kind]);

  function submit() {
    // Guests can try every tool; saving asks them to log in first and then
    // saves the plan they were working on without losing it.
    if (!hub.user) return hub.openLogin(persist);
    persist();
  }

  function persist() {
    const w = tidy(work);
    // The Map Planner has no title field any more: name the plan after its
    // map and the save time so it is easy to find in the library.
    if (!w.title.trim()) {
      const d = new Date();
      const date = d.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      });
      const time = d.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      });
      w.title = `${w.map} plan · ${date} ${time}`.slice(0, 80);
    }
    wait(true);
    warn("");
    (async () => {
      try {
        const savedId = await save(w, id);
        identify(savedId);
        store(await history());
        // Same as before: after saving, open My Library (leaving a squad
        // planner this way also hands leadership over — see RoomWatcher in
        // components/hub.tsx).
        router.push("/library");
      } catch {
        warn(
          "Could not sync your work. Check your connection and sign in again if needed.",
        );
      } finally {
        wait(false);
      }
    })();
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      <Editor
        work={work}
        edit={edit}
        submit={submit}
        busy={busy}
        rows={rows}
        back={() => router.push("/#tools")}
        plan={() => router.push("/planner?squad=1")}
        planBack={() => router.push("/team")}
        exitSquad={() => router.push("/team")}
        squad={false}
        user={hub.user ? { id: hub.user.id, name: hub.user.name } : null}
        login={() =>
          kind === 3
            ? router.push("/login?next=/team")
            : hub.openLogin()
        }
      />
    </>
  );
}
