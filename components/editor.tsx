import { ArrowLeft, Save } from "lucide-react";
import { Entry, Work, names, maps } from "@/lib/work";
import Plan from "./plan";
import Replay from "./replay";
import Discuss from "./discuss";
export default function Editor({
  work: w,
  edit,
  rows,
  submit,
  busy,
  back,
  plan,
  planBack,
  exitSquad,
  squad,
  user,
  login,
}: {
  work: Work;
  edit: (w: Work) => void;
  rows: Entry[];
  submit: () => void;
  busy: boolean;
  back: () => void;
  // Open the Map Planner (used by Team Discussion's Start planning button).
  plan: () => void;
  // Return to Team Discussion without leaving the squad rooms (the server
  // refused Start planning after the planner had already opened).
  planBack: () => void;
  // Leave the squad Map Planner and return to Team Discussion.
  exitSquad: () => void;
  // True when the Map Planner was opened from the team's Start planning.
  squad: boolean;
  user: { id: string; name: string } | null;
  login: () => void;
}) {
  const patch = (change: Partial<Work>) => edit({ ...w, ...change });
  const matches = rows.filter((r) => r.data.kind === 1),
    avg = (key: "rank" | "damage" | "kills") =>
      (matches.reduce((s, r) => s + r.data[key], 0) / matches.length).toFixed(
        1,
      );
  // Team Discussion is its own screen: a shared board instead of a saved
  // plan, so it skips the plan form entirely.
  if (w.kind === 3) {
    return (
      <section>
        <button onClick={back}>
          <ArrowLeft size={16} />
          All tools
        </button>
        <h2 className="mt-5">
          <i />
          {names[w.kind]}
        </h2>
        <Discuss
          user={user}
          onLogin={login}
          onPlan={plan}
          onPlanBack={planBack}
        />
      </section>
    );
  }
  // Replay Review has its own video stage (fullscreen video + tools panel).
  if (w.kind === 2) {
    return (
      <section>
        <button onClick={back}>
          <ArrowLeft size={16} />
          All tools
        </button>
        <h2 className="mt-5">
          <i />
          {names[w.kind]}
        </h2>
        <Replay w={w} patch={patch} submit={submit} busy={busy} />
      </section>
    );
  }
  return (
    <section>
      {/* Opened from Team Discussion, the Map Planner is a squad room, so the
          back control says where it goes instead of showing "All tools". */}
      <button
        className={squad ? "exitSquadBtn" : undefined}
        onClick={squad ? exitSquad : back}
      >
        <ArrowLeft size={16} />
        {squad ? "Exit to Team Discussion" : "All tools"}
      </button>
      <h2 className="mt-5">
        <i />
        {names[w.kind]}
      </h2>
      {/* Map Planner: plain wrapper, no outer form (its chat has its own form
          and forms can't nest); it saves from its own "Save plan" button. */}
      {w.kind === 0 ? (
        <div className="planForm">
          <div className="panel">
            <Plan
              w={w}
              patch={patch}
              save={submit}
              busy={busy}
              squad={squad}
              user={user}
            />
          </div>
        </div>
      ) : (
        <form
          className="grid md:grid-cols-2 gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="panel">
            <>
              <label>
                Match map
                <select
                  value={(maps as readonly string[]).includes(w.map) ? w.map : maps[0]}
                  onChange={(e) => patch({ map: e.target.value })}
                >
                  {maps.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              {(["rank", "kills", "damage"] as const).map((k, i) => (
                <label key={k}>
                  {["Placement", "Eliminations", "Damage"][i]}
                  <input
                    required
                    type="number"
                    min={i === 0 ? 1 : 0}
                    max={[100, 99, 99999][i]}
                    value={Number.isNaN(w[k]) ? "" : w[k]}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) =>
                      patch({ [k]: e.currentTarget.valueAsNumber })
                    }
                  />
                </label>
              ))}
              {matches.length > 0 && (
                <p>
                  Average over {matches.length} saved matches: #{avg("rank")} ·{" "}
                  {avg("kills")} eliminations · {avg("damage")} damage
                </p>
              )}
            </>
          </div>
          {/* Stat Tracker keeps the session details beside its match form. */}
          <div className="panel">
            <label>
              Title
              <input
                required
                maxLength={80}
                pattern=".*\S.*"
                placeholder="Name your session"
                value={w.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <label>
              Notes
              <textarea
                rows={7}
                placeholder="What will you do differently next match?"
                maxLength={5000}
                value={w.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
            </label>
            <button className="primary" disabled={busy || w.notes.length > 5000}>
              <Save size={18} />
              {busy ? "Syncing…" : "Save to library"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
