"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowUpRight,
  ChevronsDown,
  ChevronsUp,
  Circle,
  CircleDot,
  Clock,
  Eraser,
  FastForward,
  Flag,
  Grid3x3,
  Layers,
  Maximize,
  Minimize,
  MonitorPlay,
  Package,
  Pause,
  Pencil,
  Pentagon,
  Plane,
  Play,
  Redo2,
  Rewind,
  RotateCw,
  Route,
  Save,
  Spline,
  Square,
  Type,
  Undo2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Ring, Shape, Work, colors, uid, zoneRings } from "@/lib/work";
import { parseVideoLink } from "@/lib/video";
import VideoDraw, { Point, worldOf } from "./videoDraw";

// The element currently in native fullscreen, if any (webkit prefix included).
function fsElement(): Element | null {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

// Seconds -> "m:ss" (or "h:mm:ss" for long recordings).
function clock(t: number): string {
  if (!isFinite(t) || t < 0) t = 0;
  const s = Math.floor(t),
    h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return h
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${m}:${String(r).padStart(2, "0")}`;
}

// Same drawing / marker tools as the Map Planner, in the same order.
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
  { id: "mark:enemy", label: "Enemy", Icon: UserRound },
  { id: "mark:mate", label: "Teammate", Icon: Users },
  { id: "mark:airdrop", label: "AirDrop", Icon: Package },
];
const hints: Record<string, string> = {
  pan: "Choose a tool below, then tap or drag on the video. Tap the active tool again to stop drawing and use the video controls.",
  route: "Tap the video frame to draw a route line; each tap adds the next stretch.",
  pencil: "Press and drag on the video frame to draw freehand.",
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

type Snap = { shapes: Shape[]; rings: Ring[] };
type Box = { left: number; top: number; width: number; height: number };

// Replay Review: open a gameplay video (device file or YouTube / Kick link),
// write notes, and draw on the frame with the same tools as the Map Planner.
// The video sits in the planner's fullscreen "stage": fullscreen shows the
// video filling the screen with the tools in a bottom panel (Hide / Show
// Panel, grip to pull it away), the floating Undo / Redo / Erase buttons and
// — on wide screens — the fixed drawing-tool strip on the left edge.
export default function Replay({
  w,
  patch,
  submit,
  busy,
}: {
  w: Work;
  patch: (change: Partial<Work>) => void;
  submit: () => void;
  busy: boolean;
}) {
  const [src, setSrc] = useState(""),
    [linkText, setLinkText] = useState(w.link),
    [linkError, setLinkError] = useState(""),
    [full, setFull] = useState(false),
    // Fullscreen tools panel open / collapsed.
    [open, setOpen] = useState(true),
    [saveError, setSaveError] = useState("");
  // --- annotation tools (same set as the Map Planner) ----------------------
  const [tool, setTool] = useState("pan"),
    [color, setColor] = useState(colors[0]),
    [grid, setGrid] = useState(false),
    // Fullscreen sheet tab: the drawing tools, or the review fields.
    [mode, setMode] = useState<"draw" | "review">("draw"),
    // Floating Erase button (fullscreen, top-left): separate from the
    // panel's Erase tool, like on the map.
    [fsErase, setFsErase] = useState(false),
    [selRing, setSelRing] = useState<number | null>(null),
    [labelAt, setLabelAt] = useState<Point | null>(null),
    [labelText, setLabelText] = useState(""),
    [confirmClear, setConfirmClear] = useState(false);
  const [past, setPast] = useState<Snap[]>([]),
    [future, setFuture] = useState<Snap[]>([]);
  const activeRoute = useRef<string | null>(null),
    clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const video = useRef<HTMLVideoElement>(null),
    frame = useRef<HTMLDivElement>(null),
    panel = useRef<HTMLDivElement>(null),
    wrap = useRef<HTMLDivElement>(null),
    videoFrame = useRef<HTMLDivElement>(null),
    labelRow = useRef<HTMLDivElement>(null),
    notesMain = useRef<HTMLTextAreaElement>(null),
    notesFs = useRef<HTMLTextAreaElement>(null);
  // Where the visible video picture sits inside .replayWrap (the annotation
  // layer is laid exactly over it, so drawings stay on the frame).
  const [box, setBox] = useState<Box | null>(null);
  // Playback bar for the device video (our own controls instead of the
  // browser's: the phone browsers keep a big play/pause icon in the middle
  // of a paused video, which gets in the way of drawing on the frame).
  const [paused, setPaused] = useState(true),
    [dur, setDur] = useState(0);
  const progEl = useRef<HTMLDivElement>(null),
    timeEl = useRef<HTMLSpanElement>(null),
    dragSeek = useRef(false);
  // Quarter turns (clockwise) applied to the device video, so a clip that is
  // sideways or too small on a portrait phone can be turned upright.
  const [rot, setRot] = useState(0);
  // YouTube-style player chrome over the bottom of the picture: `ctlOn` is
  // whether it is showing (it fades out by itself while the video plays),
  // `ctlOff` means the viewer put it away on purpose with the chevron button
  // and a small "Show controls" pill stays behind to bring it back. `ctlAct`
  // is bumped on every touch of the controls to restart the auto-hide wait.
  const [ctlOn, setCtlOn] = useState(true);
  const [ctlOff, setCtlOff] = useState(false);
  const [ctlAct, setCtlAct] = useState(0);
  const showCtlEl = useRef<HTMLButtonElement>(null);
  // Double-tap seek flash ("10 seconds" back / forward).
  const [nudgeFx, setNudgeFx] = useState<{ dir: 1 | -1; key: number } | null>(
    null,
  );
  const nudgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Tap tracking on the picture: with a mouse a click acts at once; with a
  // finger the tap waits a moment so a double tap can be told apart.
  const ptype = useRef("mouse");
  const tapRef = useRef<{ t: number; timer: number } | null>(null);
  useEffect(() => {
    if (ctlOff) showCtlEl.current?.focus();
  }, [ctlOff]);
  // Auto-hide: while the video plays, the controls step out of the way after
  // a few quiet seconds; pausing (or the video ending) brings them back.
  useEffect(() => {
    if (paused || !ctlOn || ctlOff) return;
    const t = setTimeout(() => {
      if (!dragSeek.current) setCtlOn(false);
    }, 3200);
    return () => clearTimeout(t);
  }, [paused, ctlOn, ctlOff, ctlAct]);
  useEffect(() => {
    if (paused && !ctlOff) setCtlOn(true);
  }, [paused, ctlOff]);
  // Pending gesture timers are dropped when leaving the screen.
  useEffect(
    () => () => {
      if (nudgeTimer.current) clearTimeout(nudgeTimer.current);
      if (tapRef.current) clearTimeout(tapRef.current.timer);
    },
    [],
  );
  // Height of the in-flow video frame in normal mode (the picture is laid
  // out by measure(), see below).
  const [frameH, setFrameH] = useState(0);
  // Fullscreen only: how much of the stage bottom the tools sheet covers.
  // The video area stops above the sheet so the video's own play button and
  // control bar (or the linked player's controls) are never hidden behind it.
  const [sheetTop, setSheetTop] = useState(0);

  // A saved or loaded YouTube / Kick link (live stream or normal video).
  const linked = w.link ? parseVideoLink(w.link) : null;
  const local = !!src && !w.link;
  const hasVideo = local || (!!linked && linked.ok);
  const playing = linked && linked.ok ? linked.source : null;
  const rings = w.rings ?? [];
  const ws = box ? worldOf(box.width, box.height) : { xw: 1024, yh: 576 };
  const zoneCenter: Point = [ws.yh / 2, ws.xw / 2];

  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );

  useEffect(() => {
    if (labelAt) labelRow.current?.scrollIntoView({ block: "nearest" });
  }, [labelAt]);

  // Measure the visible video picture inside the wrap (local video with
  // object-fit: contain, or the linked player's 16:9 frame).
  const measure = useCallback(() => {
    const wr = wrap.current;
    if (!wr) return;
    const wrBox = wr.getBoundingClientRect();
    let r: { left: number; top: number; width: number; height: number } | null =
      null;
    const v = video.current,
      fr = videoFrame.current;
    if (local && v) {
      // Local video: the picture is laid out in JS (instead of plain
      // width:100%) so it can be turned by quarter turns. `rot` odd turns
      // swap which way the picture is tall; the logical (unrotated) box
      // keeps the clip's real aspect and both the <video> and the drawing
      // layer are rotated together around its centre.
      const aw = wrBox.width;
      if (aw > 0) {
        const a = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9;
        const odd = rot % 2 === 1;
        const aVis = odd ? 1 / a : a; // on-screen width / height
        const cap = window.innerHeight * 0.7; // same 70% limit as before
        const fw = aw;
        const fh = full ? wrBox.height : Math.min(aw / aVis, cap);
        let vw = fw,
          vh = fw / aVis;
        if (vh > fh + 0.5) {
          vh = fh;
          vw = fh * aVis;
        }
        const vx = (fw - vw) / 2,
          vy = (fh - vh) / 2;
        const lw = odd ? vh : vw,
          lh = odd ? vw : vh;
        r = {
          left: wrBox.left + vx + (vw - lw) / 2,
          top: wrBox.top + vy + (vh - lh) / 2,
          width: lw,
          height: lh,
        };
        if (full) setFrameH((h) => (h === 0 ? h : 0));
        else {
          const nr = Math.round(fh * 100) / 100;
          setFrameH((h) => (Math.abs(h - nr) < 0.5 ? h : nr));
        }
      }
    } else if (fr) {
      const er = fr.getBoundingClientRect();
      if (er.width > 0 && er.height > 0) r = er;
    }
    if (!r) {
      setBox((b) => (b ? null : b));
      return;
    }
    const next = {
      left: Math.round((r.left - wrBox.left) * 100) / 100,
      top: Math.round((r.top - wrBox.top) * 100) / 100,
      width: Math.round(r.width * 100) / 100,
      height: Math.round(r.height * 100) / 100,
    };
    setBox((b) =>
      b &&
      Math.abs(b.left - next.left) < 0.5 &&
      Math.abs(b.top - next.top) < 0.5 &&
      Math.abs(b.width - next.width) < 0.5 &&
      Math.abs(b.height - next.height) < 0.5
        ? b
        : next,
    );
  }, [local, full, rot]);

  useEffect(() => {
    measure();
    const on = () => measure();
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    document.addEventListener("fullscreenchange", on);
    document.addEventListener("webkitfullscreenchange", on);
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(on) : null;
    if (wrap.current) ro?.observe(wrap.current);
    if (video.current) ro?.observe(video.current);
    if (videoFrame.current) ro?.observe(videoFrame.current);
    const raf = requestAnimationFrame(measure);
    const t = setTimeout(measure, 350);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
      document.removeEventListener("fullscreenchange", on);
      document.removeEventListener("webkitfullscreenchange", on);
      ro?.disconnect();
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [measure, src, w.link, full, rot]);

  // Fullscreen: measure the gap between the bottom of the stage and the top
  // of the tools sheet, and shrink the video area up by that much.
  const measureSheet = useCallback(() => {
    const fr = frame.current,
      pn = panel.current;
    if (!fr || !pn) return;
    let v = 0;
    if (full) {
      const a = fr.getBoundingClientRect(),
        b = pn.getBoundingClientRect();
      v = Math.max(0, Math.round((a.bottom - b.top) * 100) / 100);
    }
    setSheetTop((cur) => (cur === v ? cur : v));
  }, [full]);

  useEffect(() => {
    measureSheet();
    const on = () => measureSheet();
    window.addEventListener("resize", on);
    document.addEventListener("fullscreenchange", on);
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(on) : null;
    if (panel.current) ro?.observe(panel.current);
    if (frame.current) ro?.observe(frame.current);
    const raf = requestAnimationFrame(measureSheet);
    const t = setTimeout(measureSheet, 350);
    return () => {
      window.removeEventListener("resize", on);
      document.removeEventListener("fullscreenchange", on);
      ro?.disconnect();
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [measureSheet, full, mode, open, src, w.link]);

  // Native fullscreen (with the webkit prefix for iPad Safari) keeps `full`
  // in step with the browser; if the browser refuses it, the `.isFull` CSS
  // class gives the same in-page fullscreen layout.
  useEffect(() => {
    const sync = () => {
      setFull(fsElement() === frame.current);
      measure();
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, [measure]);

  // While fullscreen is on, a pinch (two fingers) must not zoom the page.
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

  // Fullscreen tools panel: drag it downward (from the grip or from the top of
  // the panel) to hide it, and drag the collapsed bar upward to show it again,
  // like a bottom sheet (same behaviour as the Map Planner panel).
  useEffect(() => {
    const el = panel.current;
    if (!full || !el) return;
    let sy = 0,
      dy = 0,
      dragging = false,
      pulling = false,
      fromGrip = false,
      lastEnd = 0;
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
      fromGrip = open && !!(e.target as Element | null)?.closest?.(".panelGrip");
      sy = e.touches[0].clientY;
    };
    const move = (e: TouchEvent) => {
      if (!dragging || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      if (!open) {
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
        if (!fromGrip && el.scrollTop > 0) {
          sy = y;
          return;
        }
        if (fromGrip && e.cancelable) e.preventDefault();
        dy = y - sy;
        if (dy <= 0) return;
        if (e.cancelable) e.preventDefault();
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

  function toggleFull() {
    const el = frame.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => void })
      | null;
    if (!el) return;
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
    if (full) {
      setFull(false);
      return;
    }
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

  // --- device video playback (YouTube-style overlay controls) ---------------
  // The time text and progress fill are updated straight in the DOM on each
  // timeupdate so playing doesn't re-render the whole toolset four times a
  // second.
  const syncTime = useCallback(() => {
    const v = video.current;
    if (!v) return;
    const t = v.currentTime || 0,
      d = isFinite(v.duration) ? v.duration : 0;
    const pct = d > 0 ? Math.min(1, Math.max(0, t / d)) : 0;
    const pe = progEl.current;
    if (pe && !dragSeek.current) {
      pe.style.setProperty("--p", `${(pct * 100).toFixed(2)}%`);
      pe.setAttribute("aria-valuenow", String(Math.round(t)));
      pe.setAttribute("aria-valuetext", `${clock(t)} of ${clock(d)}`);
    }
    if (timeEl.current)
      timeEl.current.textContent = `${clock(t)} / ${clock(d)}`;
  }, []);
  function togglePlay() {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }
  // Any touch of the controls keeps them up and restarts the auto-hide wait
  // (the effect above watches `ctlAct`).
  function wakeCtl() {
    setCtlOn(true);
    setCtlAct((n) => n + 1);
  }
  // Chevron button: the viewer put the controls away on purpose, leaving the
  // small "Show controls" pill behind.
  function hideCtl() {
    setCtlOff(true);
    setCtlOn(false);
  }
  function showCtl() {
    setCtlOff(false);
    setCtlOn(true);
    setCtlAct((n) => n + 1);
  }
  // Progress bar: pointer drag seeks and shows the time under the finger.
  function seekFromPointer(e: ReactPointerEvent<HTMLDivElement>) {
    const el = progEl.current,
      v = video.current;
    if (!el || !v) return;
    const d = isFinite(v.duration) ? v.duration : 0;
    if (!d) return;
    const r = el.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const t = p * d;
    v.currentTime = t;
    el.style.setProperty("--p", `${(p * 100).toFixed(2)}%`);
    el.setAttribute("aria-valuenow", String(Math.round(t)));
    el.setAttribute("aria-valuetext", `${clock(t)} of ${clock(d)}`);
    if (timeEl.current)
      timeEl.current.textContent = `${clock(t)} / ${clock(d)}`;
  }
  // Keyboard seeking on the progress bar: arrows step 5 seconds, Home / End
  // jump to the start or end.
  function seekKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const v = video.current;
    if (!v) return;
    const d = isFinite(v.duration) ? v.duration : 0;
    let t: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") t = v.currentTime - 5;
    else if (e.key === "ArrowRight" || e.key === "ArrowUp")
      t = v.currentTime + 5;
    else if (e.key === "Home") t = 0;
    else if (e.key === "End") t = d;
    if (t === null) return;
    e.preventDefault();
    e.stopPropagation();
    v.currentTime = Math.min(Math.max(0, t), d || 0);
    syncTime();
    wakeCtl();
  }
  // Double-tap ±10 seconds on the left / right side of the picture, with a
  // short YouTube-style flash showing which way it jumped.
  function nudge(delta: number) {
    const v = video.current;
    if (!v) return;
    const d = isFinite(v.duration) ? v.duration : 0;
    v.currentTime = Math.min(Math.max(0, (v.currentTime || 0) + delta), d || 0);
    syncTime();
    setNudgeFx((cur) => ({
      dir: delta > 0 ? 1 : -1,
      key: (cur?.key ?? 0) + 1,
    }));
    if (nudgeTimer.current) clearTimeout(nudgeTimer.current);
    nudgeTimer.current = setTimeout(() => setNudgeFx(null), 800);
  }
  // Taps on the picture, YouTube style. With a mouse a click plays / pauses.
  // On a touch screen: one tap shows or hides the controls, a double tap on
  // the left / right side jumps 10 seconds, and a double tap in the middle
  // plays / pauses. (While a drawing tool is picked, `.videoLayer` catches
  // the touches instead, so nothing here fires while drawing.)
  function onFrameClick(e: ReactMouseEvent<HTMLDivElement>) {
    const v = video.current;
    if (!v) return;
    if (ptype.current === "mouse") {
      if (!ctlOff) wakeCtl();
      togglePlay();
      return;
    }
    const now = performance.now();
    const last = tapRef.current;
    if (last && now - last.t < 280) {
      clearTimeout(last.timer);
      tapRef.current = null;
      const r = e.currentTarget.getBoundingClientRect();
      const fx = (e.clientX - r.left) / (r.width || 1);
      if (fx < 0.35) nudge(-10);
      else if (fx > 0.65) nudge(10);
      else togglePlay();
      return;
    }
    if (last) clearTimeout(last.timer);
    const timer = window.setTimeout(() => {
      tapRef.current = null;
      if (ctlOff) {
        setCtlOff(false);
        setCtlOn(true);
      } else if (v.paused) {
        // Paused: the controls stay up; a tap only makes sure they are there.
        setCtlAct((n) => n + 1);
      } else {
        // Playing: a tap shows or hides the controls, like the YouTube app.
        setCtlOn((on) => !on);
        setCtlAct((n) => n + 1);
      }
    }, 300);
    tapRef.current = { t: now, timer };
  }

  // --- video source ---------------------------------------------------------
  function filePick(file: File) {
    setSrc(URL.createObjectURL(file));
    setRot(0);
    setLinkError("");
    setLinkText("");
    setSaveError("");
    patch({ file: file.name.slice(0, 255), link: "" });
  }
  function loadLink() {
    const res = parseVideoLink(linkText);
    if (!res.ok) {
      setLinkError(res.error);
      return;
    }
    setLinkError("");
    setSaveError("");
    setRot(0);
    patch({ link: linkText.trim().slice(0, 500) });
  }
  // Append a [m:ss] stamp from the device video to the notes and focus the
  // notes box that is on screen (the fullscreen one while fullscreen).
  function addStamp() {
    const t = Math.floor(video.current?.currentTime || 0);
    video.current?.pause();
    patch({
      notes:
        (w.notes.length && !w.notes.endsWith("\n") ? w.notes + "\n" : w.notes) +
        `[${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}] `,
    });
    (full ? notesFs : notesMain).current?.focus();
  }
  // Save from the fullscreen panel: the title is required for library saves.
  function saveNow() {
    if (!w.title.trim()) {
      setSaveError("Add a title first, then save.");
      (document.querySelector(".replayFsTitle") as HTMLInputElement)?.focus();
      return;
    }
    setSaveError("");
    submit();
  }

  // --- annotation history (Undo / Redo, fullscreen floating buttons) --------
  const snap = (): Snap => ({ shapes: w.shapes, rings: w.rings ?? [] });
  function edit(change: Partial<Work>) {
    setPast((p) => [...p.slice(-49), snap()]);
    setFuture([]);
    patch(change);
  }
  function undo() {
    const prev = past[past.length - 1];
    if (!prev) return;
    activeRoute.current = null;
    setPast(past.slice(0, -1));
    setFuture([snap(), ...future].slice(0, 50));
    patch(prev);
  }
  function redo() {
    const next = future[0];
    if (!next) return;
    activeRoute.current = null;
    setFuture(future.slice(1));
    setPast([...past.slice(-50), snap()]);
    patch(next);
  }
  function commit(shapes: Shape[], extra: Partial<Work> = {}) {
    activeRoute.current = null;
    edit({ shapes, ...extra });
  }

  // --- drawing on the video frame --------------------------------------------
  function draw(pts: Point[]) {
    commit([...w.shapes, { id: uid(), t: "pencil", pts, color }]);
  }
  // Drag-created shapes (line, arrow, polygon lasso, rectangle, circle).
  function createShape(kind: string, pts: Point[]) {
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
    activeRoute.current = null;
    edit({ shapes: [...w.shapes, s] });
  }
  function remove(id: string) {
    commit(w.shapes.filter((s) => s.id !== id));
  }
  // Zone circles: the drag itself records one undo step (ringBegin) and then
  // updates the positions live (ringMove); Erase removes one circle.
  function ringBegin() {
    setPast((p) => [...p.slice(-49), snap()]);
    setFuture([]);
  }
  function ringMove(next: Ring[]) {
    patch({ rings: next });
  }
  function ringRemove(i: number) {
    edit({ rings: rings.filter((_, j) => j !== i) });
    setSelRing((sn) =>
      sn === null ? null : sn === i + 1 ? null : sn > i + 1 ? sn - 1 : sn,
    );
  }
  function ringChange(i: number, change: Partial<Ring>) {
    edit({ rings: rings.map((r, j) => (j === i ? { ...r, ...change } : r)) });
  }
  // Zones list rows 1..8 are the nested circles: tap a row to highlight its
  // circle on the video (and pick the Zone tool so it can be dragged right
  // away); tap it again to un-highlight it.
  function pickZone(n: number) {
    activeRoute.current = null;
    setFsErase(false);
    dropLabel();
    if (selRing === n) {
      setSelRing(null);
      if (tool === "zone") setTool("pan");
      return;
    }
    setSelRing(n);
    if (tool !== "zone") {
      if (!rings.length) edit({ rings: zoneRings(zoneCenter) });
      setTool("zone");
    }
  }
  // A row without a circle adds one back: nested inside the innermost
  // existing circle (or the whole set of 8 if there are none yet).
  function addZoneRing(n: number) {
    activeRoute.current = null;
    setFsErase(false);
    if (!rings.length) {
      edit({ rings: zoneRings(zoneCenter) });
      setSelRing(Math.min(n, 8));
      setTool("zone");
      return;
    }
    const rs = rings.slice();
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
  function tap(p: Point) {
    const t = drawTool;
    if (t === "pan" || t === "select" || t === "pencil" || t === "zone") return;
    if (t.startsWith("mark:")) {
      commit([
        ...w.shapes,
        { id: uid(), t: "mark", at: p, kind: t.slice(5), color },
      ]);
      return;
    }
    if (t === "text") {
      setLabelAt(p);
      setLabelText("");
      setOpen(true);
      setMode("draw");
      return;
    }
    // Route stays tap-based: each tap adds the next point.
    if (t !== "route") return;
    const current = w.shapes.find((s) => s.id === activeRoute.current);
    if (current && current.t === "route") {
      // Keep `activeRoute` pointing at this route so the next tap extends
      // the same line (commit() would reset it and start a new route).
      edit({
        shapes: w.shapes.map((s) =>
          s.id === current.id ? { ...s, pts: [...(s.pts ?? []), p] } : s,
        ),
      });
    } else {
      const id = uid();
      commit([...w.shapes, { id, t: "route", pts: [p], color }]);
      activeRoute.current = id;
    }
  }
  function addLabel() {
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
  function choose(next: string) {
    activeRoute.current = null;
    setFsErase(false);
    setSelRing(null);
    // Zone tool: the first time it is picked, put the 8 nested circles on
    // the frame (around the centre) so they can be dragged into place.
    if (next === "zone" && tool !== "zone" && !rings.length)
      edit({ rings: zoneRings(zoneCenter) });
    // Tapping the already-selected tool button switches it off again.
    setTool(tool === next ? "pan" : next);
    dropLabel();
  }
  function clearAll() {
    if (!w.shapes.length && !rings.length) return;
    // Two-step confirm inside the page (native confirm() is blocked in embeds).
    if (confirmClear) {
      if (clearTimer.current) clearTimeout(clearTimer.current);
      setConfirmClear(false);
      dropLabel();
      setSelRing(null);
      commit([], { rings: [] });
      return;
    }
    setConfirmClear(true);
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setConfirmClear(false), 4000);
  }

  // Fullscreen Erase mode takes over the frame without touching the panel's
  // tool; otherwise the panel's tool (or the floating strip's) is used.
  const eraseMap = full && fsErase;
  const drawTool = eraseMap ? "select" : tool;
  // Nothing picked on the frame: the picture itself takes taps, so the
  // player behaves like YouTube (center play button, tap to show controls).
  const watching = !eraseMap && drawTool === "pan";
  const hint =
    eraseMap || drawTool === "select"
      ? hints.select
      : drawTool === "zone" && selRing !== null
        ? `Zone ${selRing} is highlighted: drag its outline on the video to move it — an inner circle can't leave the circle around it.`
        : hints[drawTool] ?? "";
  // While a drawing tool is picked it catches every tap on the video, so
  // remind people how to get back to the video's own controls.
  const activeName =
    drawTool !== "pan" && !eraseMap
      ? tools.find((t) => t.id === drawTool)?.label
      : null;
  const hintNote = activeName
    ? ` Tap ${activeName} again to stop drawing and use the video controls.`
    : "";

  const drawBox = (
    <div className="toolBox drawBox">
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
              activeRoute.current = null;
              setColor(c);
            }}
          />
        ))}
        <label className="swatchCustom" title="Custom colour">
          <input
            type="color"
            value={color}
            onChange={(e) => {
              activeRoute.current = null;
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
          disabled={!w.shapes.length && !rings.length}
          onClick={clearAll}
        >
          <Eraser size={16} /> {confirmClear ? "Tap again to clear" : "Clear all"}
        </button>
      </div>
      <p className="toolHead">Zones</p>
      <div className="zoneList">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
          const r = rings[n - 1],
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
        Zone 1 is the outer circle and each next zone is the circle inside it.
        Tap a zone to highlight it on the video, use the switch to show or hide
        it.
      </p>
      <p className="planNote">
        {hint}
        {hintNote}
      </p>
    </div>
  );

  const reviewBox = (
    <div className="toolBox infoBox reviewBox">
      {local && (
        <>
          <p className="toolHead">Timestamp</p>
          <button type="button" className="outlineBtn" onClick={addStamp}>
            <Clock size={16} /> Add timestamp
          </button>
        </>
      )}
      {playing && (
        <p className="planNote">
          {playing.live ? "Live" : "Video"} · {playing.site} — type timestamps
          in your notes by hand, e.g. [2:15].
        </p>
      )}
      <p className="toolHead">Notes</p>
      <textarea
        ref={notesFs}
        rows={5}
        placeholder="What will you do differently next match?"
        maxLength={5000}
        value={w.notes}
        onChange={(e) => patch({ notes: e.target.value })}
      />
      <p className="toolHead">Title</p>
      <input
        className="replayFsTitle"
        type="text"
        maxLength={80}
        placeholder="Name your session"
        value={w.title}
        onChange={(e) => {
          patch({ title: e.target.value });
          if (saveError) setSaveError("");
        }}
      />
      {saveError && <p role="alert">{saveError}</p>}
      <button
        type="button"
        className="primary"
        disabled={busy || w.notes.length > 5000}
        onClick={saveNow}
      >
        <Save size={18} />
        {busy ? "Syncing…" : "Save to library"}
      </button>
    </div>
  );

  return (
    <form
      className="grid md:grid-cols-2 gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="panel">
        <label>
          Open gameplay video
          <input
            type="file"
            accept="video/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) filePick(file);
            }}
          />
        </label>
        <div className="videoLink">
          <label>
            Or open a video by link
            <div className="videoLinkRow">
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="Paste a YouTube or Kick link"
                value={linkText}
                onChange={(e) => {
                  setLinkText(e.target.value);
                  if (linkError) setLinkError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    loadLink();
                  }
                }}
              />
              <button type="button" className="outlineBtn" onClick={loadLink}>
                Load link
              </button>
            </div>
          </label>
          <p className="planNote">
            YouTube or Kick — a live stream or a normal video both work.
          </p>
          {linkError && <p role="alert">{linkError}</p>}
        </div>
        <p>
          Files stay on this device.{" "}
          {w.file ? `Reopen ${w.file} with your saved notes.` : ""}
        </p>

        <div
          className={"stage replayStage" + (full ? " isFull" : "")}
          ref={frame}
        >
          <div
            className="replayWrap"
            ref={wrap}
            style={full && sheetTop > 0 ? { bottom: sheetTop } : undefined}
          >
            {hasVideo && (
              <button
                type="button"
                className="mapFullBtn"
                aria-label={full ? "Exit fullscreen" : "Fullscreen video"}
                aria-pressed={full}
                title={full ? "Exit fullscreen" : "Fullscreen"}
                onClick={toggleFull}
              >
                {full ? <Minimize size={20} /> : <Maximize size={20} />}
              </button>
            )}
            {full && (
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
                  title={
                    fsErase
                      ? "Erase: tap a drawing to remove it (tap to stop)"
                      : "Erase: pick this, then tap a drawing"
                  }
                  aria-pressed={fsErase}
                  className={fsErase ? "active" : undefined}
                  onClick={() => setFsErase((v) => !v)}
                >
                  <Eraser size={20} />
                </button>
              </div>
            )}
            {full && (
              /* Fixed strip of drawing-tool buttons on the left edge (wide
                 screens only, via CSS), like the Map Planner's: not part of
                 the Hide/Show panel, so the tools stay reachable when the
                 panel is collapsed. */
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
            {!hasVideo && (
              <div className="replayEmpty">
                <MonitorPlay size={30} />
                <p>No video loaded yet</p>
                <span>
                  Choose a video file, or paste a YouTube or Kick link above.
                </span>
              </div>
            )}
            {local && (
              /* The frame gives the video its space in the page (height set
                 by measure(); in fullscreen it fills .replayWrap). The video
                 itself is laid out inside it by measure() so the picture can
                 be turned by quarter turns. */
              <div
                className="vFrame"
                style={!full && frameH ? { height: frameH } : undefined}
                onPointerDown={(e) => {
                  ptype.current = e.pointerType || "mouse";
                }}
                onPointerMove={(e) => {
                  // Desktop: moving the mouse over a hidden bar brings it back.
                  if (e.pointerType === "mouse" && !ctlOff && !ctlOn) wakeCtl();
                }}
                onClick={onFrameClick}
              >
                <video
                playsInline
                preload="metadata"
                src={src}
                ref={video}
                style={
                  box
                    ? {
                        left: box.left,
                        top: box.top,
                        width: box.width,
                        height: box.height,
                        transform: rot
                          ? `rotate(${rot * 90}deg)`
                          : undefined,
                      }
                    : undefined
                }
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setDur(isFinite(v.duration) ? v.duration : 0);
                  setPaused(v.paused);
                  syncTime();
                  measure();
                }}
                onDurationChange={(e) => {
                  const v = e.currentTarget;
                  setDur(isFinite(v.duration) ? v.duration : 0);
                  syncTime();
                }}
                onTimeUpdate={syncTime}
                onSeeked={syncTime}
                onPlay={() => setPaused(false)}
                onPause={() => setPaused(true)}
                onEnded={() => setPaused(true)}
                onEmptied={() => setPaused(true)}
                onResize={measure}
                />
                {nudgeFx && (
                  <div
                    key={nudgeFx.key}
                    className={"vNudge" + (nudgeFx.dir > 0 ? " fwd" : " back")}
                    aria-hidden="true"
                  >
                    {nudgeFx.dir > 0 ? (
                      <FastForward size={28} fill="currentColor" />
                    ) : (
                      <Rewind size={28} fill="currentColor" />
                    )}
                    <span>10 seconds</span>
                  </div>
                )}
                {paused && watching && ctlOn && !ctlOff && (
                  <button
                    type="button"
                    className="vBigPlay"
                    aria-label="Play video"
                    title="Play"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePlay();
                      wakeCtl();
                    }}
                  >
                    <Play size={32} fill="currentColor" />
                  </button>
                )}
                <div
                  className={"vChrome" + (ctlOn && !ctlOff ? " on" : "")}
                  role="group"
                  aria-label="Video playback"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={() => wakeCtl()}
                >
                  <div
                    ref={progEl}
                    className="vProg"
                    role="slider"
                    tabIndex={0}
                    aria-label="Seek"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(dur) || 0}
                    aria-disabled={!dur}
                    onKeyDown={seekKey}
                    onPointerDown={(e) => {
                      if (!dur) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragSeek.current = true;
                      seekFromPointer(e);
                      wakeCtl();
                    }}
                    onPointerMove={(e) => {
                      if (dragSeek.current) seekFromPointer(e);
                    }}
                    onPointerUp={(e) => {
                      if (!dragSeek.current) return;
                      dragSeek.current = false;
                      if (e.currentTarget.hasPointerCapture(e.pointerId))
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      syncTime();
                    }}
                    onPointerCancel={() => {
                      dragSeek.current = false;
                      syncTime();
                    }}
                  >
                    <span className="vTrack">
                      <span className="vFill" />
                      <span className="vKnob" />
                    </span>
                  </div>
                  <div className="vRow">
                    <button
                      type="button"
                      className="vBtn vPlay"
                      aria-label={paused ? "Play video" : "Pause video"}
                      title={paused ? "Play" : "Pause"}
                      onClick={() => {
                        togglePlay();
                        wakeCtl();
                      }}
                    >
                      {paused ? (
                        <Play size={22} fill="currentColor" />
                      ) : (
                        <Pause size={22} fill="currentColor" />
                      )}
                    </button>
                    <span className="vTime" ref={timeEl}>
                      0:00 / 0:00
                    </span>
                    <span className="vGap" />
                    <button
                      type="button"
                      className="vBtn"
                      aria-label="Rotate video 90 degrees"
                      title="Rotate video"
                      onClick={() => setRot((r) => (r + 1) % 4)}
                    >
                      <RotateCw size={20} />
                    </button>
                    <button
                      type="button"
                      className="vBtn"
                      aria-label="Hide playback controls"
                      title="Hide controls"
                      onClick={hideCtl}
                    >
                      <ChevronsDown size={20} />
                    </button>
                  </div>
                </div>
                {(ctlOff || (!ctlOn && !watching)) && (
                  <button
                    type="button"
                    ref={showCtlEl}
                    className="vCtlShow"
                    aria-label="Show playback controls"
                    onClick={(e) => {
                      e.stopPropagation();
                      showCtl();
                    }}
                  >
                    <ChevronsUp size={16} />
                    Show controls
                  </button>
                )}
              </div>
            )}
            {playing && (
              <div className="videoEmbed">
                <div className="videoFrame" ref={videoFrame}>
                  <iframe
                    key={playing.embedUrl}
                    src={playing.embedUrl}
                    title={`Replay video (${playing.label})`}
                    allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
                {!full && (
                  <>
                    <div className="videoBar">
                      <span className="videoTag">
                        {playing.live ? "Live" : "Video"} · {playing.site}
                      </span>
                      <button
                        type="button"
                        className="outlineBtn small"
                        onClick={() => {
                          patch({ link: "" });
                          setLinkText("");
                          setLinkError("");
                        }}
                      >
                        Remove link
                      </button>
                    </div>
                    <p className="planNote">
                      Linked players can&apos;t share their time, so type
                      timestamps in your notes by hand, e.g. [2:15].
                    </p>
                  </>
                )}
              </div>
            )}
            {hasVideo && box && (
              <div
                className="videoLayer"
                style={{
                  left: box.left,
                  top: box.top,
                  width: box.width,
                  height: box.height,
                  transform: local && rot ? `rotate(${rot * 90}deg)` : undefined,
                }}
              >
                <VideoDraw
                  shapes={w.shapes}
                  rings={rings}
                  selRing={selRing}
                  tool={drawTool}
                  color={color}
                  grid={grid}
                  w={box.width}
                  h={box.height}
                  turn={local ? rot : 0}
                  onTap={tap}
                  onDraw={draw}
                  onCreate={createShape}
                  onRemove={remove}
                  onRemoveRing={ringRemove}
                  ringBegin={ringBegin}
                  ringMove={ringMove}
                />
              </div>
            )}
          </div>

          <div className="stageTools" ref={panel}>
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

            {full && (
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
                  Annotate
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "review"}
                  className={mode === "review" ? "active" : undefined}
                  onClick={() => {
                    setMode("review");
                    setFsErase(false);
                    dropLabel();
                  }}
                >
                  Review
                </button>
              </div>
            )}

            {open && (full ? mode === "draw" && drawBox : drawBox)}
            {open && full && mode === "review" && reviewBox}
          </div>
        </div>

        {linked && !linked.ok && <p role="alert">{linked.error}</p>}
        {local && !full && (
          <button type="button" className="outlineBtn" onClick={addStamp}>
            <Clock size={16} /> Add timestamp
          </button>
        )}
      </div>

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
            ref={notesMain}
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
  );
}
