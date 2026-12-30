"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowUpRight,
  Ship,
  Box,
  Building2,
  Car,
  ChevronDown,
  Circle,
  CircleDot,
  Download,
  Eraser,
  Eye,
  Grid3x3,
  House,
  Layers,
  LayoutGrid,
  LocateFixed,
  Maximize,
  Minimize,
  Minus,
  Move,
  Package,
  Flag,
  Pencil,
  Pentagon,
  Plane,
  Plus,
  Redo2,
  Route,
  Spline,
  Square,
  Trash2,
  Type,
  Undo2,
  UserRound,
  Users,
  Check,
  Crown,
  MessageSquare,
  Waves,
  X,
} from "lucide-react";
import {
  Work,
  Shape,
  Spot,
  Ring,
  maps,
  mapImage,
  colors,
  knowledgeKinds,
  uid,
  zoneRings,
} from "@/lib/work";
import { downloadImage } from "@/lib/snapshot";
import { BuiltinMarker, loadKnowledge } from "@/lib/knowledge";
import type { Point } from "./planner";
import { getTeam, makeLeader, type TeamRow } from "@/app/actions";
import { noteSquad, squadCache, teamFromEvent, tellSquad } from "@/lib/squadState";
import TeamChat from "./chat";
import { VoiceBar } from "./voice";
import { useSquadPlan } from "./useSquadPlan";
import { diffPlan, planFromWork, type PlanOp } from "@/lib/squadPlan";
const Planner = dynamic(() => import("./planner"), { ssr: false });

// The element currently in native fullscreen, if any (webkit prefix included).
function fsElement(): Element | null {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

const tools = [
  { id: "route", label: "Route", Icon: Route },
  { id: "pencil", label: "Pencil", Icon: Pencil },
  { id: "line", label: "Line", Icon: Spline },
  { id: "poly", label: "Polygon", Icon: Pentagon },
  { id: "rect", label: "Rectangle", Icon: Square },
  { id: "circle", label: "Circle", Icon: Circle },
  { id: "zone", label: "Zone", Icon: CircleDot },
  { id: "arrow", label: "Arrow", Icon: ArrowUpRight },
  { id: "flight", label: "Flight Path", Icon: Plane },
  { id: "text", label: "Text", Icon: Type },
  { id: "select", label: "Erase", Icon: Eraser },
  { id: "mark:drop", label: "Team Drop", Icon: Flag },
  // Team Rotation button removed; saved plans with rotation marks still
  // load and show their "R" badge (see markLabel in lib/work.ts).
  { id: "mark:enemy", label: "Enemy", Icon: UserRound },
  { id: "mark:mate", label: "Teammate", Icon: Users },
  { id: "mark:airdrop", label: "AirDrop", Icon: Package },
];
const hints: Record<string, string> = {
  pan: "Choose a tool below, then tap the map.",
  route: "Tap the map to draw a route line; each tap adds the next stretch.",
  pencil: "Press and drag on the map to draw freehand.",
  line: "Press and drag from the start to the end of the line.",
  poly: "Press and drag to draw around the area; the shape closes on release.",
  rect: "Press and drag from one corner to the opposite corner.",
  circle: "Press at the centre and drag out to the edge.",
  zone: "Drag a circle by its outline to move it — an inner circle can't leave the circle around it.",
  arrow: "Press and drag from the start to the tip of the arrow.",
  flight: "Press and drag from the flight's start (circle) to where it ends (arrow).",
  text: "Tap where the label should go.",
  select: "Tap any drawing or marker to erase it.",
};
const knowIcons: Record<string, typeof Car> = {
  Vehicle: Car,
  Boat: Ship,
  Ship,
  Garage: House,
  Hovercraft: Waves,
  Recall: LocateFixed,
  Cluster: LayoutGrid,
  Compound: Box,
  Building: House,
};

export default function Plan({
  w,
  patch,
  save,
  busy,
  squad: fromSquad,
  user,
}: {
  w: Work;
  patch: (change: Partial<Work>) => void;
  save: () => void;
  busy: boolean;
  user: { id: string; name: string } | null;
  // Show the Squad players roster — only when opened from the team's
  // Start planning button.
  squad?: boolean;
}) {
  // No drawing tool is active when the planner opens: the user picks one
  // (Route included) from the tool grid. "pan" means "no tool".
  const [tool, setTool] = useState("pan"),
    [color, setColor] = useState(colors[0]),
    [grid, setGrid] = useState(false),
    [open, setOpen] = useState(true),
    [mode, setMode] = useState<"draw" | "know">("draw"),
    // Marker kinds switched on in the Knowledge tab. Nothing is switched on
    // when the planner opens: the user ticks a kind (e.g. Vehicle) to show
    // its markers on the map.
    [show, setShow] = useState<string[]>([]),
    [knowKind, setKnowKind] = useState<string>(knowledgeKinds[0]),
    [adding, setAdding] = useState(false),
    // Info tab extras: Modify moves a placed marker; Delete knowledge clears
    // a whole kind; View all Building opens the list of Building markers.
    [fixing, setFixing] = useState(false),
    [fixId, setFixId] = useState<string | null>(null),
    [buildOpen, setBuildOpen] = useState(false),
    [buildQ, setBuildQ] = useState(""),
    [focusSpot, setFocusSpot] = useState<string | null>(null),
    [delOpen, setDelOpen] = useState(false),
    [delArm, setDelArm] = useState<string | null>(null),
    // Zone row (1..8) highlighted in the Zones list, i.e. the nested circle
    // picked for moving (Zone 1 = outermost circle).
    [selRing, setSelRing] = useState<number | null>(null),
    [error, setError] = useState("");
  // Text labels: the tap picks the spot, then an in-panel field asks for the
  // wording (native prompt() is blocked inside embedded previews).
  const [labelAt, setLabelAt] = useState<Point | null>(null),
    [labelText, setLabelText] = useState(""),
    [confirmClear, setConfirmClear] = useState(false);
  // Undo / redo history (fullscreen only) for everything drawn on the map:
  // shapes, zones, knowledge markers and the edits made to the built-in
  // knowledge data (hidden / moved markers). The chosen map is not recorded.
  type Snap = Pick<
    Work,
    "shapes" | "zones" | "knowledge" | "rings" | "knowEdits"
  >;
  // One undo step. Personal plans store the state before the change (snap);
  // the shared squad planner stores the change itself (fwd) and its reverse
  // (inv), so undo / redo only touch that change and leave teammates' marks
  // alone.
  type Step = { snap: Snap; fwd?: PlanOp[]; inv?: PlanOp[] };
  // Built-in knowledge data of the chosen map (vehicle spawns, buildings,
  // compounds, clusters); loaded from /knowledge/<map>.json once per map.
  const [builtin, setBuiltin] = useState<BuiltinMarker[]>([]);
  // Squad roster: the players in the user's team, shown only when the planner
  // was opened from the team's "Start planning" button (not from the Map
  // Planner card). The team cached by Team Discussion is shown at once, so
  // the leader's editing tools and the roster appear without waiting for
  // another round trip; it is then kept fresh on focus, every few seconds and
  // whenever another screen reports a squad change ("dz-team").
  const [squad, setSquad] = useState<TeamRow | null>(() =>
    fromSquad ? squadCache.team : null,
  );
  // The roster can be hidden to free up space on the map.
  const [squadOpen, setSquadOpen] = useState(true);
  // Giving leadership from the squad players list: first tap arms the
  // button ("Tap again to confirm"), second tap calls the server.
  const [armLeader, setArmLeader] = useState("");
  const [leaderBusy, setLeaderBusy] = useState("");
  const [leaderError, setLeaderError] = useState("");
  useEffect(() => {
    if (!fromSquad) return;
    let alive = true;
    let fetching = false;
    const apply = (t: TeamRow | null) => {
      if (!alive) return;
      noteSquad(t);
      setSquad(t);
    };
    const load = async () => {
      if (fetching) return;
      fetching = true;
      try {
        apply(await getTeam());
      } catch {
        /* keep the last known roster */
      } finally {
        fetching = false;
      }
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 8000);
    const onFocus = () => load();
    const onTeam = (e: Event) => {
      const t = teamFromEvent(e);
      if (t === undefined) load();
      else apply(t);
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("dz-team", onTeam);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dz-team", onTeam);
    };
  }, [fromSquad]);
  useEffect(() => {
    let alive = true;
    setBuiltin([]);
    setFocusSpot(null);
    loadKnowledge(w.map).then((list) => {
      if (alive) setBuiltin(list);
    });
    return () => {
      alive = false;
    };
  }, [w.map]);
  const [past, setPast] = useState<Step[]>([]),
    [future, setFuture] = useState<Step[]>([]);
  const active = useRef<string | null>(null),
    frame = useRef<HTMLDivElement>(null),
    panel = useRef<HTMLDivElement>(null),
    labelRow = useRef<HTMLDivElement>(null),
    clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    delTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    ringDrag = useRef<{ fwd: PlanOp[]; inv: PlanOp[] } | null>(null);
  // Shared squad planner: when the planner was opened from Team Discussion
  // and the player is signed in, the map belongs to the whole team. Only the
  // leader may edit it; every other member gets a live, view-only map (see
  // useSquadPlan). The permission check also happens on the server. Opened
  // from the Home card, the planner stays personal.
  const shared = !!fromSquad && !!user;
  const canEdit = !shared || squad?.isLeader === true;
  const readOnly = !canEdit;
  const sync = useSquadPlan(shared, user?.id ?? "", canEdit, (plan) => {
    patch({
      map: plan.map,
      shapes: plan.shapes,
      zones: plan.zones,
      knowledge: plan.knowledge,
      rings: plan.rings,
      knowEdits: plan.knowEdits,
    });
  });
  // If leadership is handed over while this planner is open, stop any active
  // editing mode straight away.
  useEffect(() => {
    if (!readOnly) return;
    active.current = null;
    ringDrag.current = null;
    setTool("pan");
    setAdding(false);
    setFixing(false);
    setFixId(null);
    setDelOpen(false);
    setDelArm(null);
    setFsErase(false);
    setSelRing(null);
    setLabelAt(null);
    setConfirmClear(false);
  }, [readOnly]);
  const [full, setFull] = useState(false);
  // Fullscreen zoom buttons (+ / -): each click sends a new request object.
  const [zoomReq, setZoomReq] = useState<{ f: number } | null>(null);
  // Erase mode from the fullscreen button (left side, under Undo/Redo). It
  // is separate from the panel's Erase tool: neither switches the other.
  const [fsErase, setFsErase] = useState(false);
  // Fullscreen squad buttons (below Zoom out): which floating panel is open.
  const [fsPanel, setFsPanel] = useState<"" | "squad" | "chat">("");

  useEffect(() => {
    if (labelAt) labelRow.current?.scrollIntoView({ block: "nearest" });
  }, [labelAt]);

  // Fullscreen tools panel: drag it downward (from the grip or from the top of
  // the panel) to hide it, and drag the collapsed bar upward to show it again,
  // like a bottom sheet. Native listeners are needed because React's touchmove
  // is passive and could not stop the panel/page from scrolling while pulling.
  useEffect(() => {
    const el = panel.current;
    if (!full || !el) return;
    let sy = 0,
      dy = 0,
      dragging = false,
      pulling = false,
      fromGrip = false,
      lastEnd = 0;
    // Pull distance that counts as a deliberate hide (px).
    const hideAt = () => Math.min(90, Math.max(50, el.offsetHeight * 0.22));
    const showAt = 36;
    const stopPull = () => {
      pulling = false;
      el.classList.remove("pulling");
      el.style.transform = "";
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        dragging = false;
        stopPull();
        return;
      }
      dragging = true;
      pulling = false;
      dy = 0;
      fromGrip =
        open && !!(e.target as Element | null)?.closest?.(".panelGrip");
      sy = e.touches[0].clientY;
    };
    const move = (e: TouchEvent) => {
      if (!dragging || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      if (!open) {
        // Collapsed bar: drag upward to pull the panel back up.
        if (pulling) {
          if (e.cancelable) e.preventDefault();
          dy = y - sy;
          if (dy >= 0) {
            stopPull();
            dy = 0;
            sy = y;
            return;
          }
          el.style.transform = `translateY(${Math.max(dy, -160)}px)`;
          return;
        }
        dy = y - sy;
        if (dy >= 0) return;
        if (e.cancelable) e.preventDefault();
        if (dy < -6) {
          pulling = true;
          el.classList.add("pulling");
          el.style.transform = `translateY(${Math.max(dy, -160)}px)`;
        }
        return;
      }
      if (!pulling) {
        // Content only starts pulling once it is scrolled to the very top;
        // before that a downward swipe just scrolls the panel back up.
        if (!fromGrip && el.scrollTop > 0) {
          sy = y;
          return;
        }
        if (fromGrip && e.cancelable) e.preventDefault();
        dy = y - sy;
        if (dy <= 0) return;
        if (e.cancelable) e.preventDefault();
        // A few px of finger jitter are not a pull (so taps still click).
        if (dy > 6) {
          pulling = true;
          el.classList.add("pulling");
        }
        if (pulling) el.style.transform = `translateY(${dy}px)`;
        return;
      }
      if (e.cancelable) e.preventDefault();
      dy = y - sy;
      if (dy <= 0) {
        // Pushed back above where the pull began.
        stopPull();
        dy = 0;
        sy = y;
        return;
      }
      el.style.transform = `translateY(${dy}px)`;
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      const wasPulling = pulling,
        pulled = dy;
      dy = 0;
      stopPull();
      if (!wasPulling) return;
      lastEnd = Date.now();
      if (open) {
        if (pulled > hideAt()) setOpen(false);
      } else if (pulled < -showAt) {
        setOpen(true);
      }
    };
    const cancel = () => {
      dragging = false;
      dy = 0;
      stopPull();
    };
    // A pull that started on a button must not also "click" that button.
    const swallowClick = (e: Event) => {
      if (Date.now() - lastEnd < 350) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", cancel);
    el.addEventListener("click", swallowClick, true);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", cancel);
      el.removeEventListener("click", swallowClick, true);
      el.classList.remove("pulling");
      el.style.transform = "";
    };
  }, [full, open]);
  useEffect(
    () => () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
    },
    [],
  );

  // Fullscreen for the map: native Fullscreen API (with the webkit-prefixed
  // variant for iPad Safari), with an in-page CSS fallback when the browser
  // refuses it (e.g. iPhone Safari or an embedded preview).
  useEffect(() => {
    const sync = () => {
      const f = fsElement() === frame.current;
      setFull(f);
      if (!f) setFsErase(false);
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  // While fullscreen is on, a pinch anywhere in it (the map, the floating
  // tools panel, the empty edges) must not zoom the page. One finger can
  // still scroll the tools panel; only two-finger pinches are cancelled.
  useEffect(() => {
    if (!full) return;
    const noPinch = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const noGesture = (e: Event) => e.preventDefault();
    document.addEventListener("touchmove", noPinch, { passive: false });
    document.addEventListener("gesturestart", noGesture);
    document.addEventListener("gesturechange", noGesture);
    return () => {
      document.removeEventListener("touchmove", noPinch);
      document.removeEventListener("gesturestart", noGesture);
      document.removeEventListener("gesturechange", noGesture);
    };
  }, [full]);
  function toggleFull() {
    const el = frame.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => void })
      | null;
    if (!el) return;
    // Native fullscreen is on: leave it (the fullscreenchange event keeps
    // `full` in step with the browser).
    if (fsElement()) {
      const d = document as Document & {
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const exit = d.exitFullscreen ?? d.webkitExitFullscreen;
      if (exit) {
        try {
          const r = exit.call(d);
          if (r && typeof (r as Promise<void>).catch === "function")
            (r as Promise<void>).catch(() => setFull(false));
        } catch {
          setFull(false);
        }
      } else {
        setFull(false);
      }
      return;
    }
    // The in-page fallback fullscreen is on: just switch it off.
    if (full) {
      setFull(false);
      setFsErase(false);
      return;
    }
    // Ask the browser for real fullscreen; if it says no, use the fallback.
    const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
    if (req) {
      try {
        const r = req.call(el) as Promise<void> | void;
        if (r && typeof (r as Promise<void>).catch === "function")
          (r as Promise<void>).catch(() => setFull(true));
      } catch {
        setFull(true);
      }
    } else {
      setFull(true);
    }
  }

  function addLabel() {
    if (readOnly) return;
    const text = labelText.trim().slice(0, 80);
    if (!text || !labelAt) return;
    commit([...w.shapes, { id: uid(), t: "text", at: labelAt, text, color }]);
    setLabelAt(null);
    setLabelText("");
  }
  function dropLabel() {
    setLabelAt(null);
    setLabelText("");
  }

  // --- history ------------------------------------------------------------
  function snap(): Snap {
    return {
      shapes: w.shapes,
      zones: w.zones,
      knowledge: w.knowledge,
      rings: w.rings ?? [],
      knowEdits: w.knowEdits,
    };
  }
  // Apply a change to the plan. In the squad planner the same change is sent
  // to the team straight away, so it shows up on everyone's planner.
  function applyChange(change: Partial<Work>) {
    if (readOnly) return;
    if (!shared) {
      patch(change);
      return;
    }
    const ops = diffPlan(planFromWork(w), planFromWork({ ...w, ...change }));
    if (ops.length) sync.send(ops);
    else patch(change);
  }
  // Record the current map state, then apply a change.
  function edit(change: Partial<Work>) {
    if (readOnly) return;
    if (shared) {
      const before = planFromWork(w);
      const after = planFromWork({ ...w, ...change });
      const fwd = diffPlan(before, after);
      if (!fwd.length) {
        patch(change);
        return;
      }
      setPast((p) => [
        ...p.slice(-49),
        { snap: snap(), fwd, inv: diffPlan(after, before) },
      ]);
      setFuture([]);
      sync.send(fwd);
      return;
    }
    setPast((p) => [...p.slice(-49), { snap: snap() }]);
    setFuture([]);
    patch(change);
  }
  function undo() {
    if (readOnly) return;
    const step = past[past.length - 1];
    if (!step) return;
    active.current = null;
    setPast(past.slice(0, -1));
    if (shared) {
      // Undo only this change: redo brings it back.
      if (step.inv?.length) sync.send(step.inv);
      setFuture([step, ...future].slice(0, 50));
      return;
    }
    setFuture([{ snap: snap() }, ...future].slice(0, 50));
    patch(step.snap);
  }
  function redo() {
    if (readOnly) return;
    const step = future[0];
    if (!step) return;
    active.current = null;
    setFuture(future.slice(1));
    if (shared) {
      if (step.fwd?.length) sync.send(step.fwd);
      setPast([...past.slice(-49), step]);
      return;
    }
    setPast([...past.slice(-49), { snap: snap() }]);
    patch(step.snap);
  }

  // --- edits ------------------------------------------------------------
  function commit(shapes: Shape[], extra: Partial<Work> = {}) {
    if (readOnly) return;
    active.current = null;
    edit({ shapes, ...extra });
  }

  // --- map interactions -----------------------------------------------
  function draw(pts: Point[], id?: string) {
    if (readOnly) return;
    const s: Shape = { id: id ?? uid(), t: "pencil", pts, color };
    if (!shared) {
      commit([...w.shapes, s]);
      return;
    }
    // The growing preview was streamed under this id, so the plan may
    // already hold a partial copy of it: the undo step must remove the whole
    // stroke by id (diffing against `w` would only step back to the last
    // preview frame).
    active.current = null;
    setPast((p) => [
      ...p.slice(-49),
      { snap: snap(), fwd: [{ t: "shape", shape: s }], inv: [{ t: "del", id: s.id }] },
    ]);
    setFuture([]);
    sync.send([{ t: "shape", shape: s }]);
  }
  // While the leader's pencil is moving, the growing stroke is streamed to
  // the squad under one shape id (see Planner), so teammates watch it form
  // instead of waiting for release. Empty points retract a too-short
  // preview. Locally nothing changes yet — the final draw() commits the
  // exact stroke (and its undo step) once, replacing the preview.
  function drawLive(id: string, pts: Point[], liveColor: string) {
    if (readOnly || !shared) return;
    if (!pts.length) {
      sync.send([{ t: "del", id }]);
      return;
    }
    sync.send([
      { t: "shape", shape: { id, t: "pencil", pts, color: liveColor } },
    ]);
  }
  // Drag-created shapes (line, arrow, polygon lasso, rectangle, circle).
  function createShape(kind: string, pts: Point[]) {
    if (readOnly) return;
    const [a, b] = pts;
    let s: Shape;
    if (kind === "line" || kind === "arrow" || kind === "flight")
      s = { id: uid(), t: kind, pts: [a, b], color };
    else if (kind === "poly") s = { id: uid(), t: "poly", pts, color };
    else if (kind === "rect") s = { id: uid(), t: "rect", at: a, b, color };
    else if (kind === "circle")
      s = {
        id: uid(),
        t: "circle",
        at: a,
        r: Math.min(1024, Math.hypot(b[0] - a[0], b[1] - a[1])),
        color,
      };
    else return;
    active.current = null;
    edit({ shapes: [...w.shapes, s] });
  }
  function remove(id: string) {
    if (readOnly) return;
    if (id.startsWith("~")) {
      // Built-in knowledge marker: switch it off in this plan (Undo brings
      // it back).
      edit({ knowEdits: { ...(w.knowEdits ?? {}), off: [...(w.knowEdits?.off ?? []), id] } });
      if (fixId === id) setFixId(null);
      return;
    }
    commit(w.shapes.filter((s) => s.id !== id));
  }
  // Zone circles: the drag itself records one undo step (ringBegin) and then
  // updates the positions live (ringMove); Erase removes one circle.
  function ringBegin() {
    if (readOnly) return;
    if (shared) {
      // One undo step for the whole drag: it only moves the rings, so undo /
      // redo are simply the rings before / after the drag.
      const cur: PlanOp[] = [{ t: "rings", rings: w.rings ?? [] }];
      ringDrag.current = { fwd: cur, inv: cur };
      setPast((p) => [
        ...p.slice(-49),
        { snap: snap(), fwd: ringDrag.current!.fwd, inv: ringDrag.current!.inv },
      ]);
      setFuture([]);
      return;
    }
    setPast((p) => [...p.slice(-49), { snap: snap() }]);
    setFuture([]);
  }
  function ringMove(rings: Ring[]) {
    if (readOnly) return;
    if (shared && ringDrag.current) {
      const fwd: PlanOp[] = [{ t: "rings", rings }];
      ringDrag.current.fwd = fwd;
      // Keep the redo target of the drag's history step up to date.
      setPast((p) =>
        p.length ? [...p.slice(0, -1), { ...p[p.length - 1], fwd }] : p,
      );
      sync.send(fwd);
      return;
    }
    patch({ rings });
  }
  function ringRemove(i: number) {
    if (readOnly) return;
    edit({ rings: (w.rings ?? []).filter((_, j) => j !== i) });
    setSelRing((sn) =>
      sn === null ? null : sn === i + 1 ? null : sn > i + 1 ? sn - 1 : sn,
    );
  }
  function ringChange(i: number, change: Partial<Ring>) {
    if (readOnly) return;
    edit({
      rings: (w.rings ?? []).map((r, j) => (j === i ? { ...r, ...change } : r)),
    });
  }
  // Zones list rows 1..8 are the nested circles: tap a row to highlight its
  // circle on the map (and pick the Zone tool so it can be dragged right
  // away); tap it again to un-highlight it.
  function pickZone(n: number) {
    if (readOnly) return;
    active.current = null;
    setFsErase(false);
    setError("");
    dropLabel();
    if (selRing === n) {
      setSelRing(null);
      if (tool === "zone") setTool("pan");
      return;
    }
    setSelRing(n);
    if (tool !== "zone") {
      if (!(w.rings ?? []).length) edit({ rings: zoneRings([512, 512]) });
      setTool("zone");
    }
  }
  // A row without a circle (removed with X/Erase, or never placed) adds one
  // back: a new circle nested inside the innermost existing one (or the
  // whole set of 8 if there are none yet).
  function addZoneRing(n: number) {
    if (readOnly) return;
    active.current = null;
    setFsErase(false);
    setError("");
    if (!(w.rings ?? []).length) {
      edit({ rings: zoneRings([512, 512]) });
      setSelRing(Math.min(n, 8));
      setTool("zone");
      return;
    }
    const rs = (w.rings ?? []).slice();
    const inner = rs[rs.length - 1];
    rs.push({
      at: [inner.at[0], inner.at[1]],
      r: Math.max(8, Math.min(inner.r * 0.5, inner.r - 2)),
      on: true,
    });
    edit({ rings: rs });
    setSelRing(rs.length);
    if (tool !== "zone") setTool("zone");
  }
  function addSpot(kind: string, at: Point) {
    if (readOnly) return;
    if (w.knowledge.length >= 2000) return;
    // A marker you just placed should be visible: switch its kind on.
    setShow((s) => (s.includes(kind) ? s : [...s, kind]));
    edit({
      knowledge: [...w.knowledge, { id: uid(), kind: kind as Spot["kind"], at }],
    });
  }
  // Modify knowledge: move a marker picked on the map to the tapped spot.
  // Works for both your own markers and the built-in knowledge markers (the
  // move is saved in this plan's knowEdits).
  function spotMove(id: string, at: Point) {
    if (readOnly) return;
    if (id.startsWith("~")) {
      edit({
        knowEdits: {
          ...(w.knowEdits ?? {}),
          at: { ...(w.knowEdits?.at ?? {}), [id]: at },
        },
      });
      const b = builtin.find((x) => x.id === id);
      // Keep its kind visible where it was put.
      if (b) setShow((v) => (v.includes(b.kind) ? v : [...v, b.kind]));
      return;
    }
    const s = w.knowledge.find((k) => k.id === id);
    if (!s) return;
    edit({
      knowledge: w.knowledge.map((k) => (k.id === id ? { ...k, at } : k)),
    });
    // Keep it visible where it was put.
    setShow((v) => (v.includes(s.kind) ? v : [...v, s.kind]));
  }
  // Delete knowledge: first tap arms the kind, second tap (within 4 s)
  // removes every marker of that kind — your own markers are deleted and
  // the built-in ones are switched off in this plan.
  function deleteKind(kind: string) {
    if (readOnly) return;
    if (delArm === kind) {
      if (delTimer.current) clearTimeout(delTimer.current);
      setDelArm(null);
      const ids = builtin
        .filter((b) => b.kind === kind && !offSet.has(b.id))
        .map((b) => b.id);
      edit({
        knowledge: w.knowledge.filter((s) => s.kind !== kind),
        knowEdits: ids.length
          ? { ...edits, off: [...(edits.off ?? []), ...ids] }
          : w.knowEdits,
      });
      setFixId(null);
      setFocusSpot((cur) => (cur && ids.includes(cur) ? null : cur));
      return;
    }
    setDelArm(kind);
    if (delTimer.current) clearTimeout(delTimer.current);
    delTimer.current = setTimeout(() => setDelArm(null), 4000);
  }
  function pick(p: Point) {
    if (readOnly) return;
    // `tool` is the Strategy tool; when Knowledge "Add" mode is active the
    // Planner passes `know:<kind>` as mapTool instead, so branch on that.
    const tool = mapTool;
    // Pencil never uses taps: strokes come from press-and-drag only.
    if (tool === "pan" || tool === "select" || tool === "pencil") return;
    if (tool === "knowMod") {
      // Tap after picking a marker: move it here.
      if (fixId) {
        spotMove(fixId, p);
        setFixId(null);
      }
      return;
    }
    if (tool.startsWith("know:")) {
      addSpot(tool.slice(5), p);
      return;
    }
    if (tool.startsWith("mark:")) {
      commit([
        ...w.shapes,
        { id: uid(), t: "mark", at: p, kind: tool.slice(5), color },
      ]);
      return;
    }
    if (tool === "text") {
      setLabelAt(p);
      setLabelText("");
      return;
    }
    // Route stays tap-based: each tap adds the next numbered point.
    // Line, Polygon, Rectangle, Circle and Arrow are drawn by dragging.
    if (tool !== "route") return;
    const current = w.shapes.find((s) => s.id === active.current);
    if (current && current.t === "route") {
      // Keep `active` pointing at this route so the next tap extends the
      // same line (commit() would reset it and start a new route instead).
      edit({
        shapes: w.shapes.map((s) =>
          s.id === current.id ? { ...s, pts: [...(s.pts ?? []), p] } : s,
        ),
      });
    } else {
      const id = uid();
      commit([...w.shapes, { id, t: "route", pts: [p], color }]);
      active.current = id;
    }
  }

  function choose(next: string) {
    if (readOnly) return;
    active.current = null;
    setFsErase(false);
    setSelRing(null);
    // Picking a drawing tool takes the map back from Info Add/Modify mode.
    setAdding(false);
    setFixing(false);
    // Zone tool: the first time it is picked, put the 8 nested circles on
    // the map (around the centre) so they can be dragged into place.
    if (next === "zone" && tool !== "zone" && !(w.rings ?? []).length)
      edit({ rings: zoneRings([512, 512]) });
    // Tapping the already-selected tool button switches it off again.
    setTool(tool === next ? "pan" : next);
    setError("");
    dropLabel();
  }
  function chooseMap(m: string) {
    if (readOnly) return;
    active.current = null;
    setFixId(null);
    setFocusSpot(null);
    setBuildOpen(false);
    setBuildQ("");
    // The built-in knowledge edits belong to the old map's data set.
    applyChange({ map: m, knowEdits: undefined });
  }
  function clearAll() {
    if (readOnly) return;
    if (
      !w.shapes.length &&
      !w.zones.length &&
      !w.knowledge.length &&
      !(w.rings ?? []).length &&
      !(w.knowEdits?.off?.length || Object.keys(w.knowEdits?.at ?? {}).length)
    )
      return;
    // Two-step confirm inside the page (native confirm() is blocked in embeds).
    if (confirmClear) {
      if (clearTimer.current) clearTimeout(clearTimer.current);
      setConfirmClear(false);
      dropLabel();
      setSelRing(null);
      setFixId(null);
      setFocusSpot(null);
      commit([], { zones: [], knowledge: [], rings: [], knowEdits: undefined });
      return;
    }
    setConfirmClear(true);
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setConfirmClear(false), 4000);
  }
  const knowActive = mode === "know" && adding;
  const fixActive = mode === "know" && fixing && !adding;
  // Fullscreen Erase mode takes over the map without touching the panel's tool.
  const eraseMap = full && fsErase;
  const mapTool = readOnly
    ? "pan"
    : eraseMap
      ? "select"
      : knowActive
        ? `know:${knowKind}`
        : fixActive
          ? "knowMod"
          : tool;
  // Every kind shown in the Knowledge lists: the standard ones plus any
  // other kinds found in markers of older saved plans.
  const spotKinds = Array.from(
    new Set<string>([...knowledgeKinds, ...w.knowledge.map((s) => s.kind)]),
  );
  // Built-in knowledge: markers switched off in this plan (erased, or
  // removed with Delete knowledge) are left out of counts and lists.
  const edits = w.knowEdits ?? {};
  const offSet = new Set(edits.off ?? []);
  const builtinOn = builtin.filter((b) => !offSet.has(b.id));
  const kindCount = (kind: string) =>
    builtinOn.filter((b) => b.kind === kind).length +
    w.knowledge.filter((s) => s.kind === kind).length;
  const buildingCount = kindCount("Building");
  const builtinBuildings = builtinOn.filter((b) => b.kind === "Building");
  // "View all Building": search by building name or type; first 40 shown.
  const bq = buildQ.trim().toLowerCase();
  const buildHits = (
    bq
      ? builtinBuildings.filter((b) =>
          `${b.name ?? ""} ${b.type ?? ""}`.toLowerCase().includes(bq),
        )
      : builtinBuildings
  );
  const shownBuildings = buildHits.slice(0, 40);
  const userBuildings = w.knowledge.filter((s) => s.kind === "Building");
  // Readers cannot open the Info tab to toggle marker kinds, so always show
  // every custom marker the leader placed plus any built-in kind they moved.
  const movedIds = new Set(Object.keys(edits.at ?? {}));
  const renderShow = readOnly
    ? Array.from(
        new Set([
          ...w.knowledge.map((s) => s.kind),
          ...builtin.filter((b) => movedIds.has(b.id)).map((b) => b.kind),
        ]),
      )
    : show;
  const hint = readOnly
    ? "View only — only the team leader can use the planning tools. Their changes appear here live."
    : eraseMap
      ? hints.select
      : knowActive
        ? `Tap the map to add a ${knowKind} marker.`
        : fixActive
          ? fixId
            ? "Now tap where the marker should move to."
            : "Tap a marker to pick it, then tap its new position."
        : tool === "zone" && selRing !== null
          ? `Zone ${selRing} is highlighted: drag its outline on the map to move it — an inner circle can't leave the circle around it.`
          : hints[tool] ?? "";

  // Leader-only: hand leadership to another player from the squad players
  // list (two taps so it cannot happen by accident). The server re-checks
  // that the caller really is the leader; this planner then switches to
  // view-only for the former leader and uses the returned, updated team.
  async function giveLeadership(memberId: string) {
    if (!squad?.isLeader || leaderBusy) return;
    if (armLeader !== memberId) {
      setArmLeader(memberId);
      setLeaderError("");
      return;
    }
    setArmLeader("");
    setLeaderBusy(memberId);
    setLeaderError("");
    try {
      const res = await makeLeader(memberId);
      if (!res.ok) {
        setLeaderError(res.error);
        return;
      }
      if (res.team) {
        noteSquad(res.team);
        setSquad(res.team);
        tellSquad(res.team);
      }
    } catch {
      setLeaderError(
        "Could not hand over leadership. Check your connection and try again.",
      );
    } finally {
      setLeaderBusy("");
    }
  }

  // Squad member rows, shared by the roster card and the fullscreen panel.
  const squadList = (collapsed: boolean) =>
    squad ? (
      <>
        <ul className="teamMembers" hidden={collapsed}>
          {squad.members.map((m) => (
            <li key={m.id} className="teamMember">
              <span className="postAvatar" aria-hidden="true">
                {(m.name || "?").trim().charAt(0).toUpperCase() || "?"}
              </span>
              <span className="teamMemberName">
                <span className="teamMemberText">{m.name}</span>
                {m.me && <span className="teamMe">you</span>}
              </span>
              {!m.isLeader && m.ready && (
                <span
                  className="teamReadyMark"
                  role="img"
                  aria-label={`${m.name} is ready`}
                  title="Ready"
                >
                  <Check size={14} strokeWidth={3} aria-hidden="true" />
                </span>
              )}
              {m.isLeader ? (
                <span className="teamBadge">
                  <Crown size={13} /> Leader
                </span>
              ) : squad.isLeader ? (
                <button
                  type="button"
                  className={
                    "chip teamLeaderBtn" +
                    (armLeader === m.id ? " armed" : "")
                  }
                  aria-label={
                    armLeader === m.id
                      ? `Confirm giving leadership to ${m.name}`
                      : `Give leadership to ${m.name}`
                  }
                  disabled={!!leaderBusy}
                  onClick={() => giveLeadership(m.id)}
                >
                  <Crown size={13} />
                  {armLeader === m.id
                    ? "Tap again to confirm"
                    : leaderBusy === m.id
                      ? "Giving…"
                      : "Give leadership"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {!collapsed && leaderError && (
          <p className="planNote" role="alert">
            {leaderError}
          </p>
        )}
      </>
    ) : null;

  return (
    <>
      <div className={"stage" + (full ? " isFull" : "")} ref={frame}>
      {readOnly ? (
        <div className="readOnlyBanner" role="status">
          <span className="readOnlyIcon" aria-hidden="true">
            <Eye size={18} />
          </span>
          <span>
            <strong>View only · {w.map}</strong>
            <span>
              {squad
                ? "Only the team leader can use the planning tools. Their changes appear on this map live."
                : "Checking your squad role…"}
            </span>
          </span>
        </div>
      ) : (
        <div>
          <p className="fieldLabel">Choose map</p>
          <div className="mapPicker five" role="radiogroup" aria-label="Choose map">
            {maps.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={w.map === m}
                className={w.map === m ? "active" : undefined}
                onClick={() => chooseMap(m)}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      )}

      {squad && squad.members.length > 0 && (
        <div className="squadBox" aria-label="Squad players">
          <div className="discussHead">
            <p className="toolHead">
              <Users size={16} /> Squad players
            </p>
            <span className="squadActs">
              <span className="teamCount">
                {squad.members.length}{" "}
                {squad.members.length === 1 ? "player" : "players"}
              </span>
              <button
                type="button"
                className="squadToggle"
                aria-expanded={squadOpen}
                onClick={() => setSquadOpen((v) => !v)}
              >
                {squadOpen ? "Hide" : "Show"}
                <ChevronDown size={15} />
              </button>
            </span>
          </div>
          {squadList(!squadOpen)}
        </div>
      )}

      {/* Planning with the squad: keep the team chat within reach. Closed by
          default so the map stays in view; new messages keep arriving. */}
      {fromSquad && (
        <>
          <VoiceBar compact />
          <TeamChat user={user} compact startClosed />
        </>
      )}

      <div className="plannerWrap">
        <button
          type="button"
          className="mapFullBtn"
          aria-label={full ? "Exit fullscreen" : "Fullscreen map"}
          aria-pressed={full}
          title={full ? "Exit fullscreen" : "Fullscreen"}
          onClick={toggleFull}
        >
          {full ? <Minimize size={20} /> : <Maximize size={20} />}
        </button>
        {full && (
          <div className="mapZoom" role="group" aria-label="Map zoom">
            <button
              type="button"
              aria-label="Zoom in"
              title="Zoom in"
              onClick={() => setZoomReq({ f: 1 })}
            >
              <Plus size={20} />
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              title="Zoom out"
              onClick={() => setZoomReq({ f: -1 })}
            >
              <Minus size={20} />
            </button>
          </div>
        )}
        {full && fromSquad && (
          /* Squad buttons below Zoom out: the roster and the team chat stay
             reachable in fullscreen, where the cards above the map hide. */
          <div className="mapFsSquad" role="group" aria-label="Squad">
            <button
              type="button"
              aria-label="Squad players"
              title="Squad players"
              aria-pressed={fsPanel === "squad"}
              className={fsPanel === "squad" ? "active" : undefined}
              onClick={() =>
                setFsPanel((p) => (p === "squad" ? "" : "squad"))
              }
            >
              <Users size={20} />
            </button>
            <button
              type="button"
              aria-label="Squad chat"
              title="Squad chat"
              aria-pressed={fsPanel === "chat"}
              className={fsPanel === "chat" ? "active" : undefined}
              onClick={() => setFsPanel((p) => (p === "chat" ? "" : "chat"))}
            >
              <MessageSquare size={20} />
            </button>
          </div>
        )}
        {full && fromSquad && fsPanel === "squad" && squad && (
          <div className="fsSquadPanel" aria-label="Squad players">
            <div className="discussHead">
              <p className="toolHead">
                <Users size={16} /> Squad players
              </p>
              <span className="teamCount">
                {squad.members.length}{" "}
                {squad.members.length === 1 ? "player" : "players"}
              </span>
            </div>
            {squadList(false)}
          </div>
        )}
        {full && fromSquad && fsPanel === "chat" && (
          <div className="fsChatPanel">
            <VoiceBar compact />
            <TeamChat user={user} compact startClosed={false} toggle={false} />
          </div>
        )}
        {full && !readOnly && (
          <div className="mapHistory">
            <button
              type="button"
              aria-label="Undo"
              title="Undo"
              disabled={!past.length}
              onClick={undo}
            >
              <Undo2 size={20} />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo"
              disabled={!future.length}
              onClick={redo}
            >
              <Redo2 size={20} />
            </button>
            <button
              type="button"
              aria-label="Erase"
              title={fsErase ? "Erase: tap a drawing to remove it (tap to stop)" : "Erase: pick this, then tap a drawing"}
              aria-pressed={fsErase}
              className={fsErase ? "active" : undefined}
              onClick={() => setFsErase((v) => !v)}
            >
              <Eraser size={20} />
            </button>
          </div>
        )}
        {full && !readOnly && (
          /* Fixed strip of drawing-tool buttons on the left edge. It is not
             part of the Hide/Show tools panel: the panel can be collapsed and
             the tools stay reachable. Hidden by CSS below 768px, where the
             tools live in the bottom panel as before. */
          <div className="toolRail" role="toolbar" aria-label="Drawing tools">
            {tools.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={tool === id}
                className={tool === id ? "active" : undefined}
                onClick={() => choose(id)}
              >
                <Icon size={18} />
              </button>
            ))}
          </div>
        )}
        <Planner
          src={mapImage(w.map)}
          shapes={w.shapes}
          spots={w.knowledge}
          tool={mapTool}
          color={color}
          grid={grid}
          zones={w.zones}
          rings={w.rings ?? []}
          selRing={selRing}
          ringBegin={ringBegin}
          ringMove={ringMove}
          ringRemove={ringRemove}
          showSpots={renderShow}
          builtin={builtin}
          knowEdits={edits}
          focusSpot={readOnly ? null : focusSpot}
          pickSpot={readOnly ? null : fixId}
          onSpotPick={(id) => setFixId((cur) => (cur === id ? null : id))}
          zoom={zoomReq}
          full={full}
          readOnly={readOnly}
          pick={pick}
          draw={draw}
          drawLive={shared && canEdit ? drawLive : undefined}
          create={createShape}
          remove={remove}
        />
      </div>

      <div className="stageTools" ref={panel}>
      {/* Fullscreen keeps the floating tools panel clean: no "Connecting…"
          or "last edited" strip. Real sync errors still surface. */}
      {shared && (!full || sync.error) && (
        <div
          className={"squadSync" + (sync.error ? " err" : "")}
          role="status"
        >
          <span
            className="chatLive"
            title={
              readOnly
                ? "The leader's changes show up here live"
                : "Your changes show up live for everyone in your squad"
            }
          >
            <i aria-hidden="true" />{" "}
            {sync.ready
              ? readOnly
                ? "Live squad plan · view only"
                : "Live squad plan"
              : "Connecting…"}
          </span>
          <span className="squadSyncText">
            {sync.error
              ? sync.error
              : (sync.last
                  ? sync.last.mine
                    ? "You edited last"
                    : `${sync.last.name} edited last`
                  : "Nothing drawn yet") +
                (readOnly
                  ? " · only the team leader can use the planning tools."
                  : " · your changes appear live for everyone in your squad.")}
          </span>
        </div>
      )}
      {readOnly ? (
        <div className="readOnlyPanel">
          <span className="readOnlyIcon" aria-hidden="true">
            <Eye size={19} />
          </span>
          <span>
            <strong>View only</strong>
            <span>
              {squad
                ? "The team leader is in control of the map tools. Follow their plan as it updates live."
                : "Checking your squad role…"}
            </span>
          </span>
        </div>
      ) : (
        <>
      {full && open && (
        <div className="panelGrip" title="Drag down to hide the panel">
          <span />
        </div>
      )}
      <button
        type="button"
        className="outlineBtn toggleBar"
        onClick={() => setOpen(!open)}
      >
        <Layers size={17} />
        {open ? "Hide Panel" : "Show Panel"}
      </button>

      <div className="planTabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "draw"}
          className={mode === "draw" ? "active" : undefined}
          onClick={() => {
            setMode("draw");
            setFsErase(false);
          }}
        >
          Strategy
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "know"}
          className={mode === "know" ? "active" : undefined}
          onClick={() => {
            setMode("know");
            setFsErase(false);
            dropLabel();
          }}
        >
          Info
        </button>
      </div>

      {open && (
        <div className={"toolBox drawBox" + (mode === "draw" ? "" : " tabOff")}>
          <p className="toolHead">Drawing Tools</p>
          <div className="toolGrid">
            {tools.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={tool === id}
                className={tool === id ? "active" : undefined}
                onClick={() => choose(id)}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </div>
          {tool === "text" && labelAt && (
            <div className="toolBox labelBox" ref={labelRow}>
              <p className="toolHead">Label text</p>
              <div className="planRow">
                <input
                  type="text"
                  aria-label="Label text"
                  placeholder="e.g. Rotate here"
                  maxLength={80}
                  autoFocus
                  value={labelText}
                  enterKeyHint="done"
                  onChange={(e) => setLabelText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addLabel();
                    }
                  }}
                />
                <button
                  type="button"
                  className="chip active"
                  disabled={!labelText.trim()}
                  onClick={addLabel}
                >
                  Add
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-label="Cancel label"
                  onClick={dropLabel}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}
          <p className="toolHead">Change Color</p>
          <div className="swatches">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
                className={color === c ? "active" : undefined}
                style={{ background: c }}
                onClick={() => {
                  active.current = null;
                  setColor(c);
                }}
              />
            ))}
            <label className="swatchCustom" title="Custom colour">
              <input
                type="color"
                value={color}
                onChange={(e) => {
                  active.current = null;
                  setColor(e.target.value);
                }}
              />
              +
            </label>
          </div>
          <div className="planRow">
            <button
              type="button"
              className={grid ? "chip active" : "chip"}
              aria-pressed={grid}
              onClick={() => setGrid(!grid)}
            >
              <Grid3x3 size={16} /> Grid
            </button>
            <button
              type="button"
              className="chip danger"
              disabled={
                !w.shapes.length &&
                !w.zones.length &&
                !w.knowledge.length &&
                !(w.rings ?? []).length
              }
              onClick={clearAll}
            >
              <Eraser size={16} /> {confirmClear ? "Tap again to clear" : "Clear all"}
            </button>
          </div>
          <p className="toolHead">Zones</p>
          <div className="zoneList">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
              const r = (w.rings ?? [])[n - 1],
                on = r ? r.on !== false : false,
                picked = selRing === n && !!r;
              return (
                <div key={n} className={"zoneRow" + (picked ? " active" : "")}>
                  <button
                    type="button"
                    className="zoneName"
                    aria-pressed={picked}
                    onClick={() => (r ? pickZone(n) : addZoneRing(n))}
                  >
                    <i />
                    Zone {n}
                    <em>
                      {!r
                        ? "Add circle"
                        : picked
                          ? on
                            ? "Selected · drag it"
                            : "Selected · hidden"
                          : n === 1
                            ? "Outer circle"
                            : `${Math.round(r.r)} px`}
                    </em>
                  </button>
                  {r && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`Show Zone ${n}`}
                      className={"switch" + (on ? " on" : "")}
                      onClick={() => ringChange(n - 1, { on: !on })}
                    >
                      <span />
                    </button>
                  )}
                  {r && (
                    <button
                      type="button"
                      className="zoneDel"
                      aria-label={`Remove Zone ${n}`}
                      onClick={() => ringRemove(n - 1)}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p>
            Zone 1 is the outer circle and each next zone is the circle inside
            it. Tap a zone to highlight it on the map, use the switch to show
            or hide it.
          </p>
        </div>
      )}

      {open && (
        <div
          className={"toolBox infoBox" + (mode === "know" ? "" : " tabOff")}
          onClickCapture={() => {
            // Desktop fullscreen shows both panels at once: using an Info
            // control arms the Info map modes (Add / Modify) again.
            if (full && mode !== "know") setMode("know");
          }}
        >
          <p className="toolHead">Show / Hide</p>
          <div className="knowList">
            {spotKinds.map((k) => {
              const Icon = knowIcons[k] ?? Box,
                on = show.includes(k),
                n = kindCount(k);
              return (
                <label key={k} className="knowRow">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => {
                      const next = !on;
                      setShow((s) =>
                        next ? [...s.filter((x) => x !== k), k] : s.filter((x) => x !== k),
                      );
                      // Switching a kind off also drops its highlight.
                      if (!next) {
                        setFixId((cur) => {
                          const b = builtin.find((x) => x.id === cur);
                          return b?.kind === k ? null : cur;
                        });
                        setFocusSpot((cur) => {
                          const b = builtin.find((x) => x.id === cur);
                          return b?.kind === k ? null : cur;
                        });
                      }
                    }}
                  />
                  <Icon size={16} />
                  {k}
                  <span>{n}</span>
                </label>
              );
            })}
          </div>
          <p className="toolHead">Buildings</p>
          <button
            type="button"
            className="outlineBtn knowBtn"
            aria-expanded={buildOpen}
            onClick={() => {
              setBuildOpen((v) => !v);
              // Opening the list also puts the Building markers on the map.
              if (buildingCount)
                setShow((s) =>
                  s.includes("Building") ? s : [...s, "Building"],
                );
            }}
          >
            <Building2 size={16} />
            View all Building
            <b className="knowCount">{buildingCount}</b>
            <ChevronDown
              size={16}
              className={buildOpen ? "knowChev flip" : "knowChev"}
            />
          </button>
          {buildOpen &&
            (buildingCount ? (
              <>
                <input
                  className="buildSearch"
                  type="search"
                  placeholder="Search buildings by name or type"
                  aria-label="Search buildings"
                  value={buildQ}
                  onChange={(e) => setBuildQ(e.target.value)}
                />
                <p className="planNote">
                  {bq
                    ? `${buildHits.length} ${buildHits.length === 1 ? "building matches" : "buildings match"} “${buildQ.trim()}”`
                    : `${builtinBuildings.length} built-in buildings`}
                  {buildHits.length > shownBuildings.length
                    ? ` — first ${shownBuildings.length} shown, type to search`
                    : ""}
                  . Tap the target icon to highlight one on the map.
                </p>
                <div className="spotList">
                  {userBuildings.map((s) => (
                    <div key={s.id} className="spotRow">
                      <span>
                        <House size={15} aria-hidden="true" />
                        <b>Building</b> · {Math.round(s.at[0])},{" "}
                        {Math.round(s.at[1])}
                      </span>
                      <button
                        type="button"
                        aria-label="Delete Building marker"
                        onClick={() =>
                          edit({
                            knowledge: w.knowledge.filter(
                              (x) => x.id !== s.id,
                            ),
                          })
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                  {shownBuildings.map((b) => (
                    <div
                      key={b.id}
                      className={
                        "spotRow" + (focusSpot === b.id ? " focus" : "")
                      }
                    >
                      <span className="bComp">
                        <b>{b.name || "Building"}</b>
                        {b.type && b.type !== b.name ? (
                          <small>{b.type}</small>
                        ) : null}
                      </span>
                      <button
                        type="button"
                        className="bFocus"
                        aria-label={`Highlight ${b.name || "building"} on the map`}
                        aria-pressed={focusSpot === b.id}
                        onClick={() => {
                          setShow((s) =>
                            s.includes("Building") ? s : [...s, "Building"],
                          );
                          setFocusSpot((cur) => (cur === b.id ? null : b.id));
                        }}
                      >
                        <LocateFixed size={16} />
                      </button>
                    </div>
                  ))}
                  {!shownBuildings.length && !userBuildings.length && (
                    <p className="planNote">
                      No building matches “{buildQ.trim()}”.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="planNote">
                No Building markers yet — pick Building under Add info
                and tap the map.
              </p>
            ))}

          <p className="toolHead">Manage info</p>
          <button
            type="button"
            className={"outlineBtn knowBtn" + (fixing ? " active" : "")}
            aria-pressed={fixing}
            onClick={() => {
              const next = !fixing;
              setFixing(next);
              setFixId(null);
              if (next) {
                setAdding(false);
                setDelOpen(false);
                // Make the existing markers (your own and the built-in
                // knowledge data still switched on in this plan) visible so
                // they can be tapped.
                setShow((s) =>
                  Array.from(
                    new Set([
                      ...s,
                      ...w.knowledge.map((k) => k.kind),
                      ...builtinOn.map((b) => b.kind),
                    ]),
                  ),
                );
                setBuildOpen(false);
              }
            }}
          >
            <Move size={16} />
            {fixing ? "Stop modifying" : "Modify info"}
          </button>
          {fixing && (
            <p className="planNote">
              {fixId
                ? "Marker picked — now tap where it should move to on the map."
                : "Tap a marker on the map, then tap its new position."}
            </p>
          )}

          <p className="toolHead">Add info</p>
          <div className="planRow">
            <select
              aria-label="Marker type"
              value={knowKind}
              onChange={(e) => setKnowKind(e.target.value)}
            >
              {knowledgeKinds.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={adding ? "chip active" : "chip"}
              aria-pressed={adding}
              onClick={() => {
                const next = !adding;
                setAdding(next);
                setFsErase(false);
                if (next) {
                  setFixing(false);
                  setFixId(null);
                }
              }}
            >
              {adding ? (
                <>
                  <X size={16} /> Stop adding
                </>
              ) : (
                <>+ Add {knowKind}</>
              )}
            </button>
          </div>
          {adding && (
            <p className="planNote">Tap the map to place a {knowKind} marker.</p>
          )}

          <button
            type="button"
            className="outlineBtn knowBtn"
            aria-expanded={delOpen}
            onClick={() => setDelOpen((v) => !v)}
          >
            <Trash2 size={16} />
            Delete info
            <ChevronDown
              size={16}
              className={delOpen ? "knowChev flip" : "knowChev"}
            />
          </button>
          {delOpen && (
            <div className="delList">
              {spotKinds.map((k) => {
                const n = kindCount(k);
                return (
                  <button
                    key={k}
                    type="button"
                    className={"chip" + (delArm === k ? " danger" : "")}
                    disabled={!n}
                    onClick={() => deleteKind(k)}
                  >
                    {delArm === k
                      ? `Tap again to delete ${n} ${k}`
                      : `Delete ${k} (${n})`}
                  </button>
                );
              })}
            </div>
          )}

          <p className="toolHead">
            Your markers
            <b className="knowCount">{w.knowledge.length}</b>
          </p>
          {w.knowledge.length > 0 ? (
            <div className="spotList">
              {w.knowledge.map((s) => {
                const KindIcon = knowIcons[s.kind] ?? Box;
                return (
                <div key={s.id} className="spotRow">
                  <span>
                    <KindIcon size={15} aria-hidden="true" />
                    <b>{s.kind}</b> · {Math.round(s.at[0])}, {Math.round(s.at[1])}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete ${s.kind} marker`}
                    onClick={() =>
                      edit({
                        knowledge: w.knowledge.filter((x) => x.id !== s.id),
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                );
              })}
            </div>
          ) : (
            <p className="planNote">
              No custom markers yet. Pick a type, tap + Add, then tap the map
              to save vehicle, boat, garage, hovercraft, recall or building
              spots for your squad.
            </p>
          )}
        </div>
      )}
        </>
      )}
      </div>
      </div>

      <p>
        {w.map} · {w.shapes.length}{" "}
        {w.shapes.length === 1 ? "drawing" : "drawings"}
        {w.zones.length ? `, ${w.zones.length} ${w.zones.length === 1 ? "zone" : "zones"}` : ""}
        {(w.rings ?? []).length
          ? `, zone (${(w.rings ?? []).length} nested ${(w.rings ?? []).length === 1 ? "circle" : "circles"})`
          : ""}
        {w.knowledge.length
          ? `, ${w.knowledge.length} knowledge ${w.knowledge.length === 1 ? "marker" : "markers"}`
          : ""}
        . {hint}
      </p>

      <div className={"grid gap-3 " + (readOnly ? "grid-cols-1" : "grid-cols-2")}>
        <button
          type="button"
          className="outlineBtn"
          onClick={() => {
            setError("");
            // The export includes the built-in knowledge kinds currently
            // switched on (and follows this plan's erased / moved markers).
            downloadImage(w, {
              builtin,
              kinds: renderShow,
              knowEdits: edits,
            }).catch(() => setError("Could not export the image."));
          }}
        >
          <Download size={17} /> Download map
        </button>
        {!readOnly && (
          <button type="button" className="primary" disabled={busy} onClick={save}>
            {busy ? "Syncing…" : "Save plan"}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
