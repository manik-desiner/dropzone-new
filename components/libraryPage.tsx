"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Trash2 } from "lucide-react";
import { history, remove } from "@/app/actions";
import { Entry, names } from "@/lib/work";
import { routeForKind } from "@/lib/routes";
import { useHub } from "./hub";

// /library: the player's saved plans, stats, replays and notes (protected:
// the server page redirects guests to /login?next=/library).
export default function LibraryPage() {
  const hub = useHub();
  const [rows, store] = useState<Entry[] | null>(null);
  const [busy, wait] = useState(false);
  const [armDelete, setArm] = useState("");
  const [error, warn] = useState("");

  useEffect(() => {
    if (!hub.user) return;
    let alive = true;
    history()
      .then((list) => {
        if (alive) store(list);
      })
      .catch(() => {
        if (alive) store([]);
      });
    return () => {
      alive = false;
    };
  }, [hub.user]);

  function del(id: string) {
    wait(true);
    warn("");
    (async () => {
      try {
        await remove(id);
        store(await history());
      } catch {
        warn("Could not delete that item. Check your connection and try again.");
      } finally {
        wait(false);
      }
    })();
  }

  if (!hub.user) {
    return (
      <section>
        <h2>
          <i />
          My library
        </h2>
        <p className="planNote">
          {hub.loading ? "Loading your library…" : "Log in to see your saved work."}
        </p>
        {!hub.loading && (
          <Link className="primary mt-5" href="/login?next=%2Flibrary">
            Log in
          </Link>
        )}
      </section>
    );
  }

  return (
    <section>
      <h2>
        <i />
        My library
      </h2>
      <p>
        {hub.user.name} ·{" "}
        {busy
          ? "Syncing…"
          : rows === null
            ? "Loading…"
            : `${rows.length} saved items`}
      </p>
      {error && <p role="alert">{error}</p>}
      {rows !== null && !busy && !rows.length && (
        <Link className="primary mt-5" href="/#tools">
          Explore tools <ArrowRight />
        </Link>
      )}
      {rows?.map((r) => (
        <div key={r.id} className="row">
          <Link
            className="text-left grow"
            href={`${routeForKind(r.data.kind)}?open=${r.id}`}
          >
            <span>
              <strong>{r.data.title}</strong>
              {names[r.data.kind]} ·{" "}
              {new Date(r.updated).toLocaleDateString()}
            </span>
          </Link>
          <button
            disabled={busy}
            aria-label={armDelete === r.id ? "Confirm delete" : "Delete"}
            className={armDelete === r.id ? "armed" : undefined}
            onClick={() => {
              // Two-step confirm inside the page: native confirm() is
              // blocked inside embedded previews.
              if (armDelete !== r.id) {
                setArm(r.id);
                return;
              }
              setArm("");
              del(r.id);
            }}
          >
            {armDelete === r.id ? (
              <span className="armText">Delete?</span>
            ) : (
              <Trash2 size={19} />
            )}
          </button>
        </div>
      ))}
    </section>
  );
}
