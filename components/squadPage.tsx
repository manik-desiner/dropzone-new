"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Plan from "./plan";
import { useHub } from "./hub";
import { save } from "@/app/actions";
import { Work, fresh, tidy } from "@/lib/work";

// The shared Squad Planner (/planner?squad=1): one map for the whole team,
// opened from Team Discussion's "Start planning" (the leader's button, or a
// ready member's auto-open). Only the leader draws; everyone sees live marks.
export default function SquadPage() {
  const hub = useHub();
  const router = useRouter();
  const [work, edit] = useState<Work>(() => fresh(0));
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");

  function submit() {
    if (!hub.user) return hub.openLogin(persist);
    persist();
  }

  function persist() {
    const w = tidy(work);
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
        await save(w);
        // Saving leaves the squad planner for My Library; RoomWatcher hands
        // leadership over when the squad room is left.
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

  // The squad planner needs an account (the team lives on the server). Show
  // a short prompt instead of an unusable empty planner.
  if (!hub.user) {
    return (
      <section>
        <Link href="/team">
          <ArrowLeft size={16} />
          Team Discussion
        </Link>
        <h2 className="mt-5">
          <i />
          Squad Planner
        </h2>
        <div className="panel">
          <p className="planNote">
            {hub.loading
              ? "Loading your squad…"
              : "Log in and create or join a team on Team Discussion to plan together on one shared map."}
          </p>
          {!hub.loading && (
            <div className="flex items-center gap-3">
              <Link
                className="primary"
                href="/login?next=%2Fplanner%3Fsquad%3D1"
              >
                Log in
              </Link>
              <Link className="guide" href="/team">
                Team Discussion
              </Link>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section>
      <Link href="/team">
        <ArrowLeft size={16} />
        Team Discussion
      </Link>
      <h2 className="mt-5">
        <i />
        Squad Planner
      </h2>
      <p className="planNote">
        One shared map for your squad. Only the leader draws; every mark
        appears on everyone&apos;s map live. Voice and squad chat stay open
        here.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="planForm">
        <div className="panel">
          <Plan
            w={work}
            patch={(change) => edit({ ...work, ...change })}
            save={submit}
            busy={busy}
            squad
            user={{ id: hub.user.id, name: hub.user.name }}
          />
        </div>
      </div>
    </section>
  );
}
