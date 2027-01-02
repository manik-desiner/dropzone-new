"use client";
import { useState, useRef, useEffect } from "react";
import { VoiceProvider } from "./voice";
import {
  Map,
  ChartNoAxesColumn,
  Clapperboard,
  MessagesSquare,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Menu,
  X,
  UserRound,
  Play,
  Bookmark,
  LayoutGrid,
  House,
  Trash2,
  Palette,
} from "lucide-react";
import { client } from "@/lib/auth-client";
import { noteSquad, resetSquad, tellSquad } from "@/lib/squadState";
import { trackSection } from "@/lib/analytics";
import {
  handOverSquadLeadership,
  history,
  remove,
  save,
} from "@/app/actions";
import { Entry, Work, names, fresh, load, tidy } from "@/lib/work";
import dynamic from "next/dynamic";
import Login from "./login";
import Avatar from "./avatar";
import { Logo } from "./logo";

// Screens that are not on the home page are split into their own files and
// downloaded the first time they are opened, instead of shipping the whole
// app (planner, replay editor, profile, info pages) before the first screen
// can be used. ssr:false is fine: none of these is shown on / at load, and
// the app is a client-rendered single screen.
const Editor = dynamic(() => import("./editor"), { ssr: false });
const Plan = dynamic(() => import("./plan"), { ssr: false });
const Profile = dynamic(() => import("./profile"), { ssr: false });
const ThemePicker = dynamic(() => import("./theme"), { ssr: false });
const About = dynamic(() => import("./info").then((m) => m.About), {
  ssr: false,
});
const Terms = dynamic(() => import("./info").then((m) => m.Terms), {
  ssr: false,
});
const Privacy = dynamic(() => import("./info").then((m) => m.Privacy), {
  ssr: false,
});
const icons = [Map, ChartNoAxesColumn, Clapperboard, MessagesSquare];
const desc = [
  "Map out drops and squad rotations.",
  "Track results and spot patterns.",
  "Break down clips with timed notes.",
  "Discuss your strategies with your teammates online.",
];
// Display order of the cards / tool lists, as tool ids: saved work stores the
// id (kind), so changing this order never moves anyone's plans or stats.
const order = [0, 3, 2, 1];
export default function Hub() {
  const { data: session, refetch } = client.useSession();
  const [menu, toggle] = useState(false),
    [themeOpen, setThemeOpen] = useState(false),
    [view, set] = useState("Home"),
    [squad, setSquad] = useState(false),
    [rows, store] = useState<Entry[]>([]),
    [work, edit] = useState<Work>(fresh(0)),
    [id, identify] = useState<string>(),
    [busy, wait] = useState(false),
    [armDelete, setArm] = useState(""),
    [error, warn] = useState("");
  // Google Analytics: report each section the player opens as a page view
  // (sections switch in place without changing the URL). The first screen is
  // already counted by the Google tag when the page loads, so skip it here.
  const sectionSeen = useRef(false);
  const sectionKey = view === "Editor" ? `Editor:${work.kind}` : view;
  useEffect(() => {
    if (!sectionSeen.current) {
      sectionSeen.current = true;
      return;
    }
    trackSection(view, work.kind);
  }, [sectionKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const dialog = useRef<HTMLDialogElement>(null),
    intent = useRef("");
  function login(action = "") {
    intent.current = action;
    toggle(false);
    dialog.current?.showModal();
  }
  async function run(fn: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch {
      warn(
        "Could not sync your work. Check your connection and sign in again if needed.",
      );
    } finally {
      wait(false);
    }
  }
  // Team Discussion and the Squad Planner (its own section, separate from
  // the personal Map Planner in Home) are the two squad rooms. The leader
  // leaving either room hands leadership to the next member in line.
  const inSquadRoom = view === "Squad" || (view === "Editor" && work.kind === 3);
  // Leaving a squad room never waits for the handover: the screen changes at
  // once and the server call finishes in the background (the server decides
  // whether the player is still the leader). Signing out is the one place
  // that passes `wait`, because the session cookie goes away right after.
  function handOverOnLeave(wait = false): Promise<void> {
    if (!inSquadRoom) return Promise.resolve();
    const done = handOverSquadLeadership()
      .then((res) => {
        if (res.ok) {
          // Keep the cached squad and its listeners (team panel, chat, voice,
          // planner roster) in step without them asking the server again.
          noteSquad(res.team);
          tellSquad(res.team);
        }
      })
      .catch(() => {
        /* never trap the player in the room if the handover request fails */
      });
    return wait ? done : Promise.resolve();
  }
  function goNow(next: string) {
    toggle(false);
    warn("");
    if ((next === "Saved" || next === "Profile") && !session)
      return login(next === "Saved" ? "library" : "profile");
    set(next);
    window.scrollTo(0, 0);
    if (next === "Saved" || next === "Profile" || (next === "Editor" && session))
      run(async () => store(await history()));
  }
  async function go(next: string) {
    await handOverOnLeave();
    goNow(next);
  }
  // `fromSquad` is true only when the Map Planner is opened from the team's
  // "Start planning" button, so the squad roster shows only on that path.
  // Moving from Team Discussion into the squad planner (or reopening Team
  // Discussion from inside it) stays in the squad rooms; leaving the planner
  // for Team Discussion, or either room for anything else, hands over.
  async function open(
    kind: number,
    row?: Entry,
    fromSquad = false,
    stayInSquad = false,
  ) {
    const current =
      inSquadRoom ? (work.kind === 3 ? "discussion" : "planner") : "";
    const entering =
      kind === 0 && fromSquad ? "planner" : kind === 3 ? "discussion" : "";
    const stays =
      stayInSquad ||
      (current === "discussion" &&
        (entering === "planner" || entering === "discussion"));
    if (!stays) await handOverOnLeave();
    // Squad planning is its own section (Squad Planner), not the Home
    // Map Planner tool: the leader's Start button and ready teammates'
    // auto-open land there instead of in the personal planner editor.
    if (kind === 0 && fromSquad) {
      toggle(false);
      warn("");
      setSquad(true);
      identify(undefined);
      edit(fresh(0));
      set("Squad");
      window.scrollTo(0, 0);
      return;
    }
    setSquad(fromSquad);
    identify(row?.id);
    edit(row ? load(row.data) : fresh(kind));
    goNow("Editor");
  }
  function submit() {
    if (!session) return login("save");
    persist();
  }
  function persist() {
    const w = tidy(work);
    // The Map Planner has no title field any more: name the plan after its
    // map and the save time so it is easy to find in the library.
    if (!w.title.trim()) {
      const d = new Date();
      const date = d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      w.title = `${w.map} plan · ${date} ${time}`.slice(0, 80);
    }
    run(async () => {
      identify(await save(w, id));
      store(await history());
      // Saving leaves the squad planner for My Library: hand leadership over
      // in the background and switch screens straight away.
      handOverOnLeave();
      setSquad(false);
      set("Saved");
      window.scrollTo(0, 0);
    });
  }
  // A different account (or logging out) must not see the previous player's
  // cached squad.
  useEffect(() => {
    resetSquad();
  }, [session?.user.id]);
  useEffect(() => {
    if (!session) {
      store([]);
      return;
    }
    if (intent.current) {
      const action = intent.current;
      intent.current = "";
      if (action === "save") persist();
      else if (action === "library") go("Saved");
      else if (action === "profile") go("Profile");
    }
  }, [session?.user.id]);
  const nav = (
    <>
      {["Home", "Tools", "Saved", "Profile"].map((n, i) => {
        const Icon = [House, LayoutGrid, Bookmark, UserRound][i];
        return (
          <button
            key={n}
            aria-current={view === n ? "page" : undefined}
            onClick={(e) => {
              // Taps/clicks should not leave keyboard-style focus on the tab;
              // keyboard activation (detail === 0) keeps focus as expected.
              if (e.detail > 0) e.currentTarget.blur();
              go(n);
            }}
          >
            <Icon size={17} />
            {n === "Saved" ? "My Library" : n}
          </button>
        );
      })}
    </>
  );
  const cards = (
    // id="tools" is the anchor used by the BreadcrumbList structured data in
    // lib/schema.ts (second breadcrumb: Home > Training tools).
    <section id="tools">
      <h2>
        <i />
        {view === "Home" ? "Training tools" : "All tools"}
      </h2>
      <div className="cards">
        {order.map((i) => {
          const name = names[i],
            Icon = icons[i];
          return (
            <button className="card" key={name} onClick={() => open(i)}>
              <span
                className={i === 3 ? "art artSquad" : "art"}
                style={
                  i === 3
                    ? undefined
                    : { backgroundPosition: `${50 * (i % 3)}% ${[37, 42, 28][i]}%` }
                }
              />
              <span className="symbol">
                <Icon />
              </span>
              <span className="caption">
                <strong>{name}</strong>
                <span>{desc[i]}</span>
              </span>
              <ArrowUpRight className="launch" />
            </button>
          );
        })}
      </div>
    </section>
  );
  return (
    <VoiceProvider
      user={
        session?.user
          ? { id: session.user.id, name: session.user.name }
          : null
      }
    >
      <header>
        <div className="wrap flex items-center justify-between">
          <button className="brand" onClick={() => go("Home")}>
            <Logo />
            DROP<b>ZONE</b>
          </button>
          <nav>{nav}</nav>
          <div className="flex items-center gap-3">
            {session ? (
              <>
                <button
                  className="avatarBtn"
                  aria-label="Open profile"
                  title={session.user.name}
                  onClick={() => go("Profile")}
                >
                  <Avatar
                    name={session.user.name}
                    image={session.user.image}
                    size={38}
                  />
                </button>
                <button
                  className="outlineBtn"
                  onClick={async () => {
                    // Must finish before the session goes away.
                    await handOverOnLeave(true);
                    await client.signOut();
                    store([]);
                    setSquad(false);
                    identify(undefined);
                    edit(fresh(0));
                    goNow("Home");
                  }}
                >
                  Sign out
                </button>
              </>
            ) : (
              <button className="primary small" onClick={() => login()}>
                <UserRound size={17} />
                Log in
              </button>
            )}
            <button
              className="outlineBtn themeBtn"
              aria-label="Theme"
              title="Theme"
              aria-expanded={themeOpen}
              onClick={() => setThemeOpen(!themeOpen)}
            >
              <Palette size={17} />
              Theme
            </button>
            <button
              aria-label="Menu"
              aria-expanded={menu}
              className="md:hidden"
              onClick={() => toggle(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
        {themeOpen && (
          <div className="themePop">
            <ThemePicker />
          </div>
        )}
        {menu && (
          <aside>
            {nav}
            <ThemePicker />
          </aside>
        )}
      </header>
      <main className="wrap">
        {error && <p role="alert">{error}</p>}
        {view === "Home" && (
          <div className="hero">
            <div className="eyebrow">
              PUBG MOBILE <em /> BGMI
            </div>
            <h1>
              Plan smarter.
              <br />
              <b>Win more.</b>
            </h1>
            <p>
              Map Planner, map analysis and stats, Replay Review and Team
              Discussion — plan rotations and win more with your squad, free.
            </p>
            <div className="flex items-center gap-3">
              <button className="primary" onClick={() => open(0)}>
                Start planning <ArrowRight size={18} />
              </button>
              <button className="guide" onClick={() => go("Guide")}>
                <Play size={16} fill="currentColor" />
                How it works
              </button>
            </div>
          </div>
        )}
        {(view === "Home" || view === "Tools") && cards}
        {view === "Guide" && (
          <section>
            <h2>
              <i />
              How it works
            </h2>
            <p>
              Choose a tool to start. Try it as a guest, then log in to save
              your work for free.
            </p>
            {[
              "Pick a map, then use the tools panel to draw routes, zones, lines, shapes and squad markers. Undo, redo or export the plan as an image.",
              "Post a message on the shared squad board, ask questions and plan together. Everyone can read it; log in to post.",
              "Open a local clip, pause on a decision and add a timestamp. Write what you would change next time.",
              "Enter one match at a time. Compare your placement, eliminations and damage against your saved averages.",
            ].map((text, oi) => (
              <button key={text} className="row" onClick={() => open(order[oi])}>
                <span>
                  <strong>{names[order[oi]]}</strong>
                  {text}
                </span>
                <ArrowRight />
              </button>
            ))}
          </section>
        )}
        {view === "About" && (
          <About start={() => open(0)} tools={() => go("Tools")} />
        )}
        {view === "Terms" && <Terms />}
        {view === "Privacy" && <Privacy />}
        {view === "Squad" && (
          <section>
            <button onClick={() => open(3)}>
              <ArrowLeft size={16} />
              Team Discussion
            </button>
            <h2 className="mt-5">
              <i />
              Squad Planner
            </h2>
            <p className="planNote">
              One shared map for your squad. Only the leader draws; every mark
              appears on everyone&apos;s map live. Voice and squad chat stay
              open here.
            </p>
            <div className="planForm">
              <div className="panel">
                <Plan
                  w={work}
                  patch={(change) => edit({ ...work, ...change })}
                  save={submit}
                  busy={busy}
                  squad
                  user={
                    session?.user
                      ? { id: session.user.id, name: session.user.name }
                      : null
                  }
                />
              </div>
            </div>
          </section>
        )}
        {view === "Editor" && (
          <Editor
            key={id ?? work.kind}
            work={work}
            edit={edit}
            submit={submit}
            busy={busy}
            rows={rows}
            back={() => go("Tools")}
            plan={() => open(0, undefined, true, true)}
            planBack={() => open(3, undefined, false, true)}
            exitSquad={() => open(3)}
            squad={squad}
            user={session?.user ? { id: session.user.id, name: session.user.name } : null}
            login={() => login()}
          />
        )}
        {view === "Profile" && session && (
          <Profile user={session.user} rows={rows} refetch={refetch} />
        )}
        {view === "Saved" && session && (
          <section>
            <h2>
              <i />
              My library
            </h2>
            <p>
              {session.user.name} ·{" "}
              {busy ? "Syncing…" : `${rows.length} saved items`}
            </p>
            {!busy && !rows.length && (
              <button className="primary mt-5" onClick={() => go("Tools")}>
                Explore tools <ArrowRight />
              </button>
            )}
            {rows.map((r) => (
              <div key={r.id} className="row">
                <button
                  className="text-left grow"
                  onClick={() => open(r.data.kind, r)}
                >
                  <span>
                    <strong>{r.data.title}</strong>
                    {names[r.data.kind]} ·{" "}
                    {new Date(r.updated).toLocaleDateString()}
                  </span>
                </button>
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
                    run(async () => {
                      await remove(r.id);
                      store(await history());
                    });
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
        )}
      </main>
      <footer className="siteFoot">
        <div className="wrap">
          <div className="footGrid">
            <div className="footBrand">
              <button className="brand" onClick={() => go("Home")}>
                <Logo />
                DROP<b>ZONE</b>
              </button>
              <p>
                Free training hub for PUBG Mobile and BGMI squads. Plan
                rotations, track match stats, review clips and talk strategy
                with your team, all in one place.
              </p>
            </div>
            <div className="footCol">
              <h3>Explore</h3>
              <button onClick={() => go("Home")}>Home</button>
              <button onClick={() => go("Tools")}>Tools</button>
              <button onClick={() => go("Guide")}>How it works</button>
            </div>
            <div className="footCol">
              <h3>Dropzone</h3>
              <button onClick={() => go("About")}>About us</button>
              <button onClick={() => open(0)}>Map Planner</button>
              <button onClick={() => open(3)}>Team Discussion</button>
            </div>
            <div className="footCol">
              <h3>Legal</h3>
              <button onClick={() => go("Terms")}>Terms &amp; Conditions</button>
              <button onClick={() => go("Privacy")}>Privacy Policy</button>
            </div>
          </div>
          <div className="footBase">
            <span>
              © {new Date().getFullYear()} Dropzone. All rights reserved.
            </span>
            <span>
              Independent fan project. Not affiliated with or endorsed by
              Krafton, Tencent, Level Infinite or BGMI.
            </span>
          </div>
        </div>
      </footer>
      <dialog
        ref={dialog}
        aria-label="Player account"
        onClose={(e) => e.currentTarget.querySelector("form")?.reset()}
        onCancel={() => (intent.current = "")}
      >
        <Login
          close={(success) => {
            if (!success) intent.current = "";
            dialog.current?.close();
          }}
        />
      </dialog>
    </VoiceProvider>
  );
}
