"use client";
import {
  Suspense,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { VoiceProvider } from "./voice";
import {
  Map,
  Route as RouteIcon,
  MessagesSquare,
  Menu,
  X,
  UserRound,
  Bookmark,
  House,
  Palette,
} from "lucide-react";
import dynamic from "next/dynamic";
import { client } from "@/lib/auth-client";
import { noteSquad, resetSquad, tellSquad } from "@/lib/squadState";
import { handOverSquadLeadership } from "@/app/actions";
import Login from "./login";
import Avatar from "./avatar";
import { Logo } from "./logo";

// ThemePicker is client-only (reads the saved theme from localStorage), so
// load it on the client after the header renders.
const ThemePicker = dynamic(() => import("./theme"), { ssr: false });

// The shared frame around every page: header (tabs, account, theme, mobile
// menu), footer and the login dialog. It lives in the root layout, so it
// stays mounted while the route changes — the squad voice call and the open
// dialog survive moving between pages.
export type HubUser = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  createdAt?: string | Date;
};

type HubCtx = {
  user: HubUser | null;
  // True while the session is still being fetched on first load.
  loading: boolean;
  refetch: () => Promise<unknown>;
  // Open the login dialog; onSuccess runs once the player is signed in
  // (used by "Save" on an unsaved guest plan so the work is kept).
  openLogin: (onSuccess?: () => void) => void;
};

const Ctx = createContext<HubCtx | null>(null);

export function useHub(): HubCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useHub must be used inside <Hub>");
  return ctx;
}

// Header / footer tabs. "/replay" and "/stats" are reached from the tool
// cards on the home page and the footer (keeps the header from crowding on
// tablets).
const NAV = [
  { href: "/", label: "Home", Icon: House },
  { href: "/maps", label: "Maps", Icon: Map },
  { href: "/planner", label: "Planner", Icon: RouteIcon },
  { href: "/team", label: "Team", Icon: MessagesSquare },
  { href: "/library", label: "My Library", Icon: Bookmark },
  { href: "/profile", label: "Profile", Icon: UserRound },
];

// The two squad rooms. Leaving either one for any other screen hands the
// team leadership to the next member in line (server decides; no-op if the
// player is not the leader).
function isSquadRoom(pathname: string, search: URLSearchParams) {
  if (pathname === "/team") return true;
  return pathname === "/planner" && search.get("squad") === "1";
}

// Watches route changes and runs the leadership hand-over when the player
// leaves a squad room. Kept in its own component because useSearchParams
// needs a Suspense boundary when the layout is rendered statically.
function RoomWatcher() {
  const pathname = usePathname();
  const params = useSearchParams();
  const room = isSquadRoom(pathname, params);
  const prev = useRef<boolean | null>(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = room;
    if (was === true && !room) {
      handOverSquadLeadership()
        .then((res) => {
          if (res.ok) {
            noteSquad(res.team);
            tellSquad(res.team);
          }
        })
        .catch(() => {
          /* never trap the player in the room if the handover request fails */
        });
    }
  }, [room]);
  return null;
}

export default function Hub({ children }: { children: React.ReactNode }) {
  const { data: session, refetch, isPending } = client.useSession();
  const router = useRouter();
  const pathname = usePathname();
  const user = (session?.user as HubUser | undefined) ?? null;
  const [menu, toggle] = useState(false),
    [themeOpen, setThemeOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    pending = useRef<(() => void) | null>(null);

  // Close the mobile menu when the route changes.
  useEffect(() => {
    toggle(false);
    setThemeOpen(false);
  }, [pathname]);

  // A different account (or logging out) must not see the previous player's
  // cached squad.
  useEffect(() => {
    resetSquad();
  }, [user?.id]);

  // Login dialog finished successfully: run the action that asked for it
  // (for example saving a guest's plan).
  useEffect(() => {
    if (!user) return;
    const cb = pending.current;
    if (cb) {
      pending.current = null;
      cb();
    }
  }, [user?.id, user]);

  function openLogin(onSuccess?: () => void) {
    pending.current = onSuccess ?? null;
    toggle(false);
    dialog.current?.showModal();
  }

  const active = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(href + "/");

  const nav = (
    <>
      {NAV.map(({ href, label, Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={active(href) ? "page" : undefined}
          onClick={(e) => {
            // Taps/clicks should not leave keyboard-style focus on the tab;
            // keyboard activation (detail === 0) keeps focus as expected.
            if (e.detail > 0) e.currentTarget.blur();
            toggle(false);
          }}
        >
          <Icon size={17} />
          {label}
        </Link>
      ))}
    </>
  );

  // Where to come back to after logging in from the header button.
  const loginHref =
    pathname === "/login" || pathname === "/signup"
      ? "/login"
      : `/login?next=${encodeURIComponent(pathname)}`;

  async function signOut() {
    // Must finish before the session goes away (the server decides whether
    // the player is still the leader; a quick no-op otherwise).
    try {
      const res = await handOverSquadLeadership();
      if (res.ok) {
        noteSquad(res.team);
        tellSquad(res.team);
      }
    } catch {
      /* sign out even if the handover request fails */
    }
    await client.signOut();
    resetSquad();
    router.push("/");
    router.refresh();
  }

  return (
    <Ctx.Provider value={{ user, loading: isPending, refetch, openLogin }}>
      <VoiceProvider
        user={user ? { id: user.id, name: user.name } : null}
      >
        <Suspense fallback={null}>
          <RoomWatcher />
        </Suspense>
        <header>
          <div className="wrap flex items-center justify-between">
            <Link
              className="brand"
              href="/"
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
              }}
            >
              <Logo />
              DROP<b>ZONE</b>
            </Link>
            <nav aria-label="Main">{nav}</nav>
            <div className="flex items-center gap-3">
              {user ? (
                <>
                  <Link
                    className="avatarBtn"
                    href="/profile"
                    aria-label="Open profile"
                    title={user.name}
                  >
                    <Avatar name={user.name} image={user.image} size={38} />
                  </Link>
                  <button className="outlineBtn" onClick={signOut}>
                    Sign out
                  </button>
                </>
              ) : (
                <Link className="primary small" href={loginHref}>
                  <UserRound size={17} />
                  Log in
                </Link>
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
        <main className="wrap">{children}</main>
        <footer className="siteFoot">
          <div className="wrap">
            <div className="footGrid">
              <div className="footBrand">
                <Link className="brand" href="/">
                  <Logo />
                  DROP<b>ZONE</b>
                </Link>
                <p>
                  Free training hub for PUBG Mobile and BGMI squads. Plan
                  rotations, track match stats, review clips and talk strategy
                  with your team, all in one place.
                </p>
              </div>
              <div className="footCol">
                <h3>Explore</h3>
                <Link href="/">Home</Link>
                <Link href="/maps">Maps</Link>
                <Link href="/planner">Map Planner</Link>
                <Link href="/replay">Replay Review</Link>
                <Link href="/stats">Stat Tracker</Link>
                <Link href="/guide">How it works</Link>
              </div>
              <div className="footCol">
                <h3>Dropzone</h3>
                <Link href="/about">About us</Link>
                <Link href="/team">Team Discussion</Link>
                <Link href="/library">My Library</Link>
              </div>
              <div className="footCol">
                <h3>Legal</h3>
                <Link href="/terms">Terms &amp; Conditions</Link>
                <Link href="/privacy">Privacy Policy</Link>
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
          onCancel={() => (pending.current = null)}
        >
          <Login
            close={(success) => {
              if (!success) pending.current = null;
              dialog.current?.close();
            }}
          />
        </dialog>
      </VoiceProvider>
    </Ctx.Provider>
  );
}
