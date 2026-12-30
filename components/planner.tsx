"use client";
import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { Ring, Shape, Spot, Zone, markLabel, ringRoom, uid } from "@/lib/work";
import { knowSvg, markBg, markSvg } from "@/lib/knowIcons";
import {
  BuiltinMarker,
  KnowEdits,
  spotAt,
  spotOff,
  withinZoom,
  zoomLevel,
} from "@/lib/knowledge";

export const SIZE = 1024;
// Highest map zoom with real pixels: the z=2 tile set is 4096 px for the
// 1024-unit map, i.e. 4 screen px per unit (zoom 2). Zooming further would
// only stretch pixels.
const MAX_ZOOM = 2;
export type Point = [number, number];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
      c
    ]!,
  );

// A small pin/badge anchored on its exact coordinate.
function badge(text: string, color: string, cls: string) {
  return L.divIcon({
    className: "pinWrap",
    html: `<span class="pin ${cls}" style="--c:${color}">${esc(text)}</span>`,
    iconSize: [0, 0],
  });
}

// Tools created with one press-drag-release gesture on the map.
const DRAG_TOOLS = ["pencil", "line", "poly", "rect", "circle", "arrow", "flight"];
// Flight path colours (fixed, like the in-game flight line): red/white dashes,
// a white circle at the start and a white arrowhead at the end.
const FLIGHT = { red: "#d92b2b", white: "#ffffff" };

// Twice-the-area shoelace helper (map units) to reject accidental tiny lassos.
function area2(pts: Point[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a);
}

function arrowHead(pts: Point[], len = 26): Point[] | null {
  const n = pts.length;
  if (n < 2) return null;
  const [x2, y2] = pts[n - 1],
    [x1, y1] = pts[n - 2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (d: number): Point => [
    x2 - len * Math.cos(a + d),
    y2 - len * Math.sin(a + d),
  ];
  return [[x2, y2], p(0.42), p(-0.42)];
}

export default function Planner({
  src,
  shapes,
  spots,
  tool,
  color,
  grid,
  zones,
  rings,
  selRing,
  showSpots,
  builtin,
  knowEdits,
  focusSpot,
  pickSpot,
  onSpotPick,
  zoom,
  full,
  readOnly,
  pick,
  draw,
  drawLive,
  create,
  remove,
  ringBegin,
  ringMove,
  ringRemove,
}: {
  src: string;
  shapes: Shape[];
  spots: Spot[];
  tool: string;
  color: string;
  grid: boolean;
  zones: Zone[];
  // Zone tool: nested circles, outermost first.
  rings: Ring[];
  // 1-based number of the Zone row highlighted in the tools panel, or null.
  selRing?: number | null;
  showSpots: string[];
  // Built-in map knowledge (vehicle spawns, buildings, compounds, clusters)
  // for the chosen map. Drawn by the Knowledge tab's Show/Hide switches.
  builtin?: BuiltinMarker[];
  // Built-in markers switched off or moved in this plan.
  knowEdits?: KnowEdits;
  // Built-in marker highlighted from the "View all Building" list: drawn
  // even when the compound zoom rule would hide its name at this zoom.
  focusSpot?: string | null;
  // "Modify knowledge": id of the marker picked on the map to be moved.
  pickSpot?: string | null;
  onSpotPick?: (id: string) => void;
  // Fullscreen zoom request: each new object zooms the map in (f = 1) or out
  // (f = -1) one step. Changing it re-runs the effect below.
  zoom?: { f: number } | null;
  // True while the map is shown fullscreen: two-finger pinch then zooms the
  // map itself instead of being blocked.
  full?: boolean;
  // View-only mode: tapping/dragging may pan a zoomed fullscreen map, but no
  // drawing, erasing, zone dragging or marker picking is allowed.
  readOnly?: boolean;
  pick: (p: Point) => void;
  draw: (pts: Point[], id?: string) => void;
  // Optional live preview of a pencil stroke while it is being drawn (same
  // shape id as the final commit, so viewers see it forming without
  // duplicates). Absent in solo planning, where nobody else is watching.
  drawLive?: (id: string, pts: Point[], color: string) => void;
  create: (tool: string, pts: Point[]) => void;
  remove: (id: string) => void;
  // Zone circles: record undo history before a drag, update live while
  // dragging, and erase one when tapped with the Erase tool.
  ringBegin: () => void;
  ringMove: (rings: Ring[]) => void;
  ringRemove: (index: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    body = useRef<L.LayerGroup | null>(null),
    // Built-in knowledge layer, kept apart from the drawings layer so that
    // thousands of knowledge markers are not rebuilt on every stroke.
    know = useRef<L.LayerGroup | null>(null);
  const live = useRef({
    tool,
    pick,
    draw,
    drawLive,
    create,
    remove,
    shapes,
    rings,
    ringBegin,
    ringMove,
    ringRemove,
    onSpotPick: (_id: string) => {},
    zoom: (_f: number) => {},
    full: false,
    readOnly: false,
  });
  live.current = {
    tool,
    pick,
    draw,
    drawLive,
    create,
    remove,
    shapes,
    rings,
    ringBegin,
    ringMove,
    ringRemove,
    onSpotPick: onSpotPick ?? live.current.onSpotPick,
    zoom: live.current.zoom,
    full: !!full,
    readOnly: !!readOnly,
  };
  // True while the fullscreen view is zoomed in above the fitted view; the
  // map can then be moved by dragging (except with drag-drawing tools).
  const zoomedRef = useRef(false);
  const [zoomed, setZoomed] = useState(false);
  // Bumped whenever the zoom level changes: arrowheads are redrawn at their
  // current zoom so they keep the same on-screen size instead of growing
  // with the map.
  const [zoomTick, setZoomTick] = useState(0);
  // Set right after a drag moved the map so the click the browser fires on
  // release is not treated as a tap (on the map or on a drawing under it).
  const skipClickRef = useRef(false);
  // Time (ms) of the last two-finger pinch ending; the click some browsers
  // fire when one finger lifts right after a pinch must not place a point.
  const pinchEndAt = useRef(0);

  // Create the map once per image.
  useEffect(() => {
    const bounds = L.latLngBounds([0, 0], [SIZE, SIZE]);
    // The map is a fixed canvas: no dragging, zooming or keyboard panning,
    // so taps and strokes never shift the view under the user.
    const m = L.map(el.current!, {
      crs: L.CRS.Simple,
      minZoom: -3,
      // Highest tile set is 4096 px (zoom 2): zooming further would only
      // stretch pixels.
      maxZoom: MAX_ZOOM,
      zoomSnap: 0.1,
      attributionControl: false,
      zoomControl: false,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tapHold: false,
      maxBounds: bounds.pad(0.3),
    });
    // The map is drawn from tiles (/maps/tiles/<map>/<z>/<x>_<y>.webp, 512 px
    // each) so zooming shows detail rendered for that level instead of
    // stretching one bitmap: z0 = 1024 px (2x2), z1 = 2048 px (4x4),
    // z2 = 4096 px (8x8). At fractional zooms Leaflet picks the nearest
    // (rounded) level; our + steps land just under a level, so tiles are
    // always shown shrunk, never enlarged.
    const name = (src.split("/").pop() ?? "").replace(/\.webp$/i, "");
    // Instant low-res underlay under the tiles: while sharper tiles are still
    // downloading (slow connections), the area shows this lighter picture
    // instead of black holes. It sits in the tile pane at z-index 0, below
    // the tile containers (z-index 1).
    L.imageOverlay(`/maps/${name}-preview.webp`, bounds, {
      pane: "tilePane",
      zIndex: 0,
      interactive: false,
    }).addTo(m);
    const tiles = L.tileLayer("", {
      tileSize: 512,
      minZoom: -3,
      maxZoom: 2,
      minNativeZoom: 0,
      maxNativeZoom: 2,
      bounds,
      // Only one ring of off-screen tiles is fetched ahead, so slow
      // connections are not flooded with unseen tiles.
      keepBuffer: 1,
      attribution: "",
    });
    // CRS.Simple turns lat into negative pixel y, so Leaflet's tile row index
    // runs from -n (top edge) to -1 (bottom edge) for n = 2 << z tiles per
    // side; our files number rows 0 (top) to n-1 (bottom): row = y + n.
    tiles.getTileUrl = (c: L.Coords) => {
      const n = 2 << c.z;
      const row = Math.min(n - 1, Math.max(0, c.y + n));
      return `/maps/tiles/${name}/${c.z}/${c.x}_${row}.webp`;
    };
    tiles.addTo(m);
    body.current = L.layerGroup().addTo(m);
    know.current = L.layerGroup().addTo(m);
    m.fitBounds(bounds);
    map.current = m;
    const onZoom = () => setZoomTick((n) => n + 1);
    m.on("zoomend", onZoom);

    // Fullscreen (+ / -) zoom: three steps above the fitted view (2x, 4x,
    // 8x). Zooming back out to the fit level snaps to fit.
    const markZoomed = (v: boolean) => {
      zoomedRef.current = v;
      setZoomed(v);
    };
    live.current.zoom = (factor: number) => {
      const base = m.getBoundsZoom(bounds);
      if (zoomedRef.current && factor < 0 && m.getZoom() <= base + 0.05) {
        markZoomed(false);
        m.fitBounds(bounds);
        return;
      }
      const z = Math.min(
        base + 3,
        MAX_ZOOM,
        Math.max(base, m.getZoom() + factor),
      );
      if (z <= base + 0.05) {
        markZoomed(false);
        m.fitBounds(bounds);
      } else {
        markZoomed(true);
        m.setZoom(z);
      }
    };

    const inside = (p: L.LatLng) => bounds.contains(p);
    const at = (e: L.LeafletMouseEvent): Point => [e.latlng.lat, e.latlng.lng];
    // Keep part of the map on screen: the view centre may go past the edge
    // by at most ~60 screen pixels, whatever the zoom level, so the image
    // can never be dragged out of view.
    const clampCentre = () => {
      const ppu = m.options.crs?.scale(m.getZoom()) || 1,
        pad = 60 / ppu,
        c = m.getCenter(),
        lo = -pad,
        hi = SIZE + pad,
        lat = Math.max(lo, Math.min(hi, c.lat)),
        lng = Math.max(lo, Math.min(hi, c.lng));
      if (lat !== c.lat || lng !== c.lng)
        m.setView([lat, lng], m.getZoom(), { animate: false });
    };

    m.on("click", (e) => {
      // A drag that moved the map, or a pinch, is not a tap.
      if (skipClickRef.current) {
        skipClickRef.current = false;
        return;
      }
      if (Date.now() - pinchEndAt.current < 400) return;
      if (live.current.readOnly) return;
      if (inside(e.latlng)) live.current.pick(at(e));
    });

    // Press-drag-release drawing for pencil, line, arrow, polygon (lasso),
    // rectangle and circle. Pointer events cover mouse, touch and stylus
    // alike (Leaflet's mouse events ignore touch drags when the map's own
    // dragging handler is off). Shapes are previewed live, then committed
    // on release.
    const host = el.current!;
    let stroke: Point[] | null = null;
    // Live pencil streaming: one id + colour for the stroke being drawn,
    // sent (throttled) to teammates as it grows. The final commit reuses
    // the same id, so the streamed previews and the finished stroke are a
    // single mark on every screen.
    let liveId: string | null = null;
    let liveColor = "";
    let liveAt = 0;
    let preview: L.Polyline | L.Polygon | L.Circle | L.LayerGroup | null = null;
    let pen: number | null = null;
    let kind = "";
    // Zone tool: the circle being dragged (its index, the pointer position
    // when the drag started and the circles as they were then).
    let ringDrag: {
      k: number;
      from: Point;
      base: Ring[];
      began: boolean;
    } | null = null;
    // Index of the zone circle whose outline is nearest to the given point
    // (container px) within ~18 screen px, or -1. Nearest wins (not
    // innermost) so circles packed close together can still each be picked.
    const ringAt = (cx: number, cy: number): number => {
      const rs = live.current.rings,
        ppu = m.options.crs?.scale(m.getZoom()) || 1;
      let best = -1,
        bd = 18;
      for (let i = 0; i < rs.length; i++) {
        if (rs[i].on === false) continue;
        const c = m.latLngToContainerPoint([rs[i].at[0], rs[i].at[1]]);
        const d = Math.abs(Math.hypot(cx - c.x, cy - c.y) - rs[i].r * ppu);
        if (d <= bd) {
          bd = d;
          best = i;
        }
      }
      return best;
    };
    // Panning the zoomed-in fullscreen view (one-finger drag).
    let panFrac: [number, number] = [0, 0],
      panLast: [number, number] = [0, 0],
      panMoved = 0,
      skipTimer: ReturnType<typeof setTimeout> | null = null;
    const pointAt = (e: PointerEvent): Point => {
      const ll = m.mouseEventToLatLng(
        new MouseEvent("mousemove", { clientX: e.clientX, clientY: e.clientY }),
      );
      return [ll.lat, ll.lng];
    };
    const rectPts = (a: Point, b: Point): Point[] => [
      a,
      [a[0], b[1]],
      b,
      [b[0], a[1]],
    ];
    const start = (e: PointerEvent) => {
      // In view-only mode every press behaves like the Pan tool: at the
      // fitted zoom it does nothing, and zoomed in it only moves the view.
      const t = live.current.readOnly ? "pan" : live.current.tool;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pen !== null) return;
      // Zone tool: a press on a circle's outline starts dragging that circle
      // (and every circle inside it); presses elsewhere fall through to map
      // panning when zoomed in. With the Erase tool a press on a circle
      // removes it.
      if (t === "zone" || t === "select") {
        const hb = host.getBoundingClientRect();
        const k = ringAt(e.clientX - hb.left, e.clientY - hb.top);
        if (k >= 0 && t === "select") {
          pen = e.pointerId;
          kind = "selRing";
          e.preventDefault();
          try {
            host.setPointerCapture(e.pointerId);
          } catch {}
          live.current.ringRemove(k);
          return;
        }
        if (k >= 0) {
          const rs = live.current.rings;
          ringDrag = {
            k,
            from: pointAt(e),
            base: rs.map((r) => ({
              at: [r.at[0], r.at[1]] as Point,
              r: r.r,
              on: r.on,
            })),
            began: false,
          };
          pen = e.pointerId;
          kind = "ring";
          e.preventDefault();
          try {
            host.setPointerCapture(e.pointerId);
          } catch {}
          return;
        }
      }
      if (!DRAG_TOOLS.includes(t)) {
        // Zoomed-in view: dragging moves the map for every tool that works
        // by tapping (drag-drawing tools keep drawing; at fit zoom nothing
        // moves).
        if (!zoomedRef.current) return;
        pen = e.pointerId;
        kind = "pan";
        panFrac = [0, 0];
        panLast = [e.clientX, e.clientY];
        panMoved = 0;
        e.preventDefault();
        try {
          host.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
      const p = pointAt(e);
      if (!inside(L.latLng(p[0], p[1]))) return;
      pen = e.pointerId;
      kind = t;
      e.preventDefault();
      try {
        host.setPointerCapture(e.pointerId);
      } catch {}
      stroke = [p];
      const color =
        getComputedStyle(host).getPropertyValue("--c").trim() || "#ffbd22";
      if (t === "pencil") {
        liveId = live.current.drawLive ? uid() : null;
        liveColor = color;
        liveAt = 0;
      }
      if (t === "circle") {
        preview = L.circle(p, {
          radius: 0,
          color,
          weight: 3,
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(m);
      } else if (t === "rect" || t === "poly") {
        preview = L.polygon([p, p, p], {
          color,
          weight: 3,
          fillOpacity: 0.14,
          dashArray: t === "poly" ? "6 6" : undefined,
          lineJoin: "round",
          interactive: false,
        }).addTo(m);
      } else if (t === "flight") {
        // white base + red dashes = alternating red/white segments
        preview = L.layerGroup([
          L.polyline([p, p], {
            color: FLIGHT.white,
            weight: 4,
            lineCap: "butt",
            interactive: false,
          }),
          L.polyline([p, p], {
            color: FLIGHT.red,
            weight: 4,
            dashArray: "12 12",
            lineCap: "butt",
            interactive: false,
          }),
        ]).addTo(m);
      } else {
        preview = L.polyline([p, p], {
          color,
          weight: t === "pencil" ? 4 : 3,
          lineCap: "round",
          lineJoin: "round",
          interactive: false,
        }).addTo(m);
      }
    };
    const move = (e: PointerEvent) => {
      if (pen !== e.pointerId) return;
      if (kind === "ring" && ringDrag) {
        e.preventDefault();
        const p = pointAt(e),
          base = ringDrag.base,
          k = ringDrag.k;
        let dy = p[0] - ringDrag.from[0],
          dx = p[1] - ringDrag.from[1];
        // 1) Circle k must stay inside its outer neighbour (k-1): its centre
        //    can move at most parent.r - child.r away from the parent centre.
        if (k > 0) {
          const par = base[k - 1],
            cur = base[k],
            room = ringRoom(par, cur);
          const vy = cur.at[0] + dy - par.at[0],
            vx = cur.at[1] + dx - par.at[1],
            d = Math.hypot(vy, vx);
          if (d > room && d > 0) {
            const f = room / d;
            dy = par.at[0] + vy * f - cur.at[0];
            dx = par.at[1] + vx * f - cur.at[1];
          }
        }
        // 2) Every circle that moves (k and all inner ones) keeps its centre
        //    on the map. Scaling the offset keeps the parent constraint too,
        //    since the original (unmoved) layout already satisfies it.
        let f = 1;
        for (let i = k; i < base.length; i++) {
          const [y, x] = base[i].at;
          if (dy > 0) f = Math.min(f, (1024 - y) / dy);
          if (dy < 0) f = Math.min(f, y / -dy);
          if (dx > 0) f = Math.min(f, (1024 - x) / dx);
          if (dx < 0) f = Math.min(f, x / -dx);
        }
        if (f < 1) {
          f = Math.max(0, f);
          dy *= f;
          dx *= f;
        }
        if (!ringDrag.began) {
          ringDrag.began = true;
          live.current.ringBegin();
        }
        live.current.ringMove(
          base.map((r, i) =>
            i >= k
              ? {
                  at: [r.at[0] + dy, r.at[1] + dx] as Point,
                  r: r.r,
                  on: r.on,
                }
              : r,
          ),
        );
        return;
      }
      if (kind === "pan") {
        e.preventDefault();
        const dx = e.clientX - panLast[0],
          dy = e.clientY - panLast[1];
        panLast = [e.clientX, e.clientY];
        panMoved += Math.abs(dx) + Math.abs(dy);
        panFrac[0] += dx;
        panFrac[1] += dy;
        const sx = Math.round(panFrac[0]),
          sy = Math.round(panFrac[1]);
        if (!sx && !sy) return;
        panFrac[0] -= sx;
        panFrac[1] -= sy;
        // panBy moves the view by the offset, so the image follows the
        // finger when the view moves the other way.
        m.panBy([-sx, -sy], { animate: false });
        clampCentre();
        return;
      }
      if (!stroke) return;
      e.preventDefault();
      const p = pointAt(e);
      const a = stroke[0];
      if (kind === "line" || kind === "arrow") {
        stroke = [a, p];
        (preview as L.Polyline).setLatLngs(stroke);
      } else if (kind === "flight") {
        stroke = [a, p];
        (preview as L.LayerGroup).eachLayer((l) =>
          (l as L.Polyline).setLatLngs(stroke!),
        );
      } else if (kind === "rect") {
        stroke = [a, p];
        (preview as L.Polygon).setLatLngs(rectPts(a, p));
      } else if (kind === "circle") {
        stroke = [a, p];
        (preview as L.Circle).setRadius(
          Math.min(1024, Math.hypot(p[0] - a[0], p[1] - a[1])),
        );
      } else {
        // pencil / polygon lasso: collect points along the drag path
        const last = stroke[stroke.length - 1];
        const min = kind === "poly" ? 6 : 4;
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) < min) return;
        if (stroke.length >= 400) return;
        stroke.push(p);
        if (kind === "poly")
          (preview as L.Polygon).setLatLngs([...stroke, stroke[0]]);
        else (preview as L.Polyline).setLatLngs(stroke);
        // Stream the growing pencil stroke to teammates (at most ~12/s,
        // always the latest points — intermediate sends are expendable).
        if (kind === "pencil" && liveId && live.current.drawLive) {
          const now = Date.now();
          if (now - liveAt >= 90) {
            liveAt = now;
            live.current.drawLive(liveId, stroke.slice(), liveColor);
          }
        }
      }
    };
    const end = (e: PointerEvent) => {
      if (pen !== e.pointerId) return;
      pen = null;
      try {
        host.releasePointerCapture(e.pointerId);
      } catch {}
      if (kind === "ring" || kind === "selRing") {
        kind = "";
        ringDrag = null;
        return;
      }
      if (kind === "pan") {
        kind = "";
        if (panMoved > 6) {
          skipClickRef.current = true;
          if (skipTimer) clearTimeout(skipTimer);
          // Touches never fire a click after a drag; clear the flag shortly.
          skipTimer = setTimeout(() => {
            skipClickRef.current = false;
          }, 100);
        }
        return;
      }
      preview?.remove();
      preview = null;
      const pts = stroke;
      const t = kind;
      stroke = null;
      if (!pts || pts.length < 2) return;
      const [a, b] = pts;
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // A plain tap (no real drag) never creates a shape.
      if (t === "pencil") {
        let len = 0;
        for (let i = 1; i < pts.length; i++)
          len += Math.hypot(
            pts[i][0] - pts[i - 1][0],
            pts[i][1] - pts[i - 1][1],
          );
        if (len >= 14) live.current.draw(pts, liveId ?? undefined);
        else if (liveId) {
          // Too short to keep: tell viewers to drop the streamed preview.
          live.current.drawLive?.(liveId, [], liveColor);
        }
        liveId = null;
      } else if (t === "line" || t === "arrow" || t === "flight") {
        if (dist >= 8) live.current.create(t, [a, b]);
      } else if (t === "circle") {
        if (dist >= 8) live.current.create(t, [a, b]);
      } else if (t === "rect") {
        if (Math.abs(b[0] - a[0]) >= 8 && Math.abs(b[1] - a[1]) >= 8)
          live.current.create(t, [a, b]);
      } else if (t === "poly") {
        if (pts.length >= 3 && area2(pts) >= 80) live.current.create(t, pts);
      }
    };
    host.addEventListener("pointerdown", start);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", end);
    host.addEventListener("pointercancel", end);
    // Stop pinch-zooming the page from the map: two-finger touches are
    // cancelled (or, in fullscreen, handled below), while single-finger
    // swipes are left alone so the page can scroll (CSS touch-action: pan-y
    // on the map). iOS Safari also fires gesture* events for pinches.
    const noGesture = (e: Event) => e.preventDefault();
    host.addEventListener("gesturestart", noGesture);
    host.addEventListener("gesturechange", noGesture);
    // Fullscreen pinch zoom: two fingers zoom the map between the fitted
    // view and the sharpest tile level. The map point under the fingers'
    // midpoint stays under it, so moving both fingers together also pans.
    let pinch: {
      d0: number; // finger distance when the gesture started (px)
      z0: number; // map zoom when the gesture started
      anchor: L.LatLng; // map point under the starting midpoint
    } | null = null;
    const touchDist = (t: TouchList) =>
      Math.hypot(
        t[0].clientX - t[1].clientX,
        t[0].clientY - t[1].clientY,
      ) || 1;
    const pinchStart = (e: TouchEvent) => {
      if (pinch || e.touches.length !== 2) return;
      // Always stop the page from zooming / scrolling on a two-finger touch.
      e.preventDefault();
      if (!live.current.full) return;
      // Cancel a half-drawn shape, a pan or a circle drag: the gesture is a
      // pinch now.
      pen = null;
      kind = "";
      ringDrag = null;
      if (preview) {
        preview.remove();
        preview = null;
      }
      stroke = null;
      const r = host.getBoundingClientRect(),
        t = e.touches;
      pinch = {
        d0: touchDist(t),
        z0: m.getZoom(),
        anchor: m.containerPointToLatLng([
          (t[0].clientX + t[1].clientX) / 2 - r.left,
          (t[0].clientY + t[1].clientY) / 2 - r.top,
        ]),
      };
    };
    const pinchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
      if (!pinch || e.touches.length !== 2) return;
      const t = e.touches,
        base = m.getBoundsZoom(bounds);
      const z = Math.max(
        base,
        Math.min(MAX_ZOOM, pinch.z0 + Math.log2(touchDist(t) / pinch.d0)),
      );
      if (Math.abs(z - m.getZoom()) > 0.001) m.setZoom(z, { animate: false });
      markZoomed(z > base + 0.05);
      // Re-anchor: move the view so the anchor point sits under the
      // midpoint of the two fingers again.
      const r = host.getBoundingClientRect(),
        mid = L.point(
          (t[0].clientX + t[1].clientX) / 2 - r.left,
          (t[0].clientY + t[1].clientY) / 2 - r.top,
        ),
        cur = m.latLngToContainerPoint(pinch.anchor);
      if (Math.abs(cur.x - mid.x) > 0.5 || Math.abs(cur.y - mid.y) > 0.5)
        m.panBy([cur.x - mid.x, cur.y - mid.y], { animate: false });
      clampCentre();
    };
    const pinchEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      pinch = null;
      pinchEndAt.current = Date.now();
      const base = m.getBoundsZoom(bounds);
      if (m.getZoom() <= base + 0.05) {
        // Close to the fitted view: snap back to showing the whole map.
        markZoomed(false);
        m.fitBounds(bounds);
      } else {
        markZoomed(true);
        clampCentre();
      }
    };
    host.addEventListener("touchstart", pinchStart, { passive: false });
    host.addEventListener("touchmove", pinchMove, { passive: false });
    host.addEventListener("touchend", pinchEnd);
    host.addEventListener("touchcancel", pinchEnd);
    // Keep the whole map fitted whenever its box changes size.
    const obs = new ResizeObserver(() => {
      zoomedRef.current = false;
      setZoomed(false);
      m.invalidateSize();
      m.fitBounds(bounds);
    });
    obs.observe(el.current!);
    return () => {
      host.removeEventListener("pointerdown", start);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", end);
      host.removeEventListener("pointercancel", end);
      host.removeEventListener("gesturestart", noGesture);
      host.removeEventListener("gesturechange", noGesture);
      host.removeEventListener("touchstart", pinchStart);
      host.removeEventListener("touchmove", pinchMove);
      host.removeEventListener("touchend", pinchEnd);
      host.removeEventListener("touchcancel", pinchEnd);
      if (skipTimer) clearTimeout(skipTimer);
      obs.disconnect();
      m.off("zoomend", onZoom);
      m.remove();
      map.current = null;
      body.current = null;
      know.current = null;
    };
  }, [src]);

  // Redraw every overlay whenever the plan changes.
  useEffect(() => {
    const group = body.current,
      m = map.current;
    if (!group || !m) return;
    group.clearLayers();
    const select = tool === "select";
    // Arrowheads are filled shapes in map units, so at a higher zoom they
    // would grow with the map while the line strokes stay ~3 px. Convert the
    // wanted on-screen sizes (px) to map units for the current zoom so
    // arrows always look the same size relative to the lines.
    const ppu = m.options.crs?.scale(m.getZoom()) || 1;
    const px = (v: number) => v / ppu;
    const add = (layer: L.Layer, id?: string) => {
      if (id && select) {
        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e as unknown as Event);
          if (skipClickRef.current) {
            skipClickRef.current = false;
            return;
          }
          live.current.remove(id);
        });
      }
      group.addLayer(layer);
    };
    // In Erase mode, thin strokes (pencil, line, arrow, route) get a wide
    // invisible tap target so a finger can actually hit them.
    const hit = (pts: Point[], id: string) => {
      if (!select || pts.length < 2) return;
      const target = L.polyline(pts, {
        color: "#000",
        opacity: 0,
        weight: 28,
        lineCap: "round",
        lineJoin: "round",
        interactive: true,
      });
      target.on("click", (e) => {
        L.DomEvent.stopPropagation(e as unknown as Event);
        if (skipClickRef.current) {
          skipClickRef.current = false;
          return;
        }
        live.current.remove(id);
      });
      group.addLayer(target);
    };
    const line = (pts: Point[], c: string, w: number, dash?: string) =>
      L.polyline(pts, {
        color: c,
        weight: w,
        dashArray: dash,
        lineCap: "round",
        lineJoin: "round",
        interactive: select,
      });

    if (grid) {
      const c = "rgba(255,255,255,.22)";
      for (let i = 0; i <= 8; i++) {
        const v = (SIZE / 8) * i;
        add(line([[v, 0], [v, SIZE]], c, 1));
        add(line([[0, v], [SIZE, v]], c, 1));
      }
    }

    for (const z of zones) {
      if (!z.on) continue;
      if (z.r > 0) {
        add(L.circle(z.at, { radius: z.r, color: "#fff", weight: 3, fill: false, interactive: false }));
        add(
          L.marker(z.at, {
            icon: badge(String(z.n), "#ffffff", "pinZone"),
            interactive: false,
          }),
        );
      } else {
        // centre placed, waiting for the edge tap
        add(L.circleMarker(z.at, { radius: 6, color: "#fff", fillOpacity: 1 }));
      }
    }

    // Zone tool: nested white circles (outermost first): Zone 1 is the
    // outermost, Zone 8 the innermost. Hidden ones (switched off in the Zones
    // list) are skipped; the one picked in the list gets a yellow halo.
    rings.forEach((r, i) => {
      if (r.on === false) return;
      if (selRing === i + 1)
        add(
          L.circle(r.at, {
            radius: r.r,
            color: "#ffbd22",
            opacity: 0.35,
            weight: 6,
            fill: false,
            interactive: false,
          }),
        );
      add(
        L.circle(r.at, {
          radius: r.r,
          color: selRing === i + 1 ? "#ffbd22" : "#ffffff",
          weight: 1.25,
          fill: false,
          interactive: false,
        }),
      );
    });

    for (const s of shapes) {
      const c = s.color || "#ffbd22";
      const pts = s.pts ?? [];
      if (s.t === "route") {
        // Route: a thick coloured line with light dashes on top that glide
        // along it from the first point to the last (animated in CSS via
        // stroke-dashoffset, same 26px pattern in every zoom level); no
        // arrowheads or numbered badges.
        if (pts.length > 1) {
          add(line(pts, c, 5), select ? s.id : undefined);
          add(
            L.polyline(pts, {
              color: "#ffffff",
              opacity: 0.88,
              weight: 5,
              dashArray: "14 12",
              lineCap: "round",
              lineJoin: "round",
              interactive: false,
              className: "routeFlow",
            }),
          );
        } else if (pts.length === 1) {
          // Only the first tap so far: mark where the route starts.
          add(
            L.circleMarker(pts[0], {
              radius: 5,
              color: "#0c0d10",
              weight: 2,
              fillColor: c,
              fillOpacity: 1,
              interactive: false,
            }),
          );
        }
        hit(pts, s.id);
      } else if (s.t === "pencil") {
        add(line(pts, c, 4), select ? s.id : undefined);
        hit(pts, s.id);
      } else if (s.t === "line") {
        add(line(pts, c, 3), select ? s.id : undefined);
        hit(pts, s.id);
      } else if (s.t === "poly" && pts.length > 2) {
        add(
          L.polygon(pts, {
            color: c,
            weight: 3,
            fillOpacity: 0.16,
            interactive: select,
          }),
          s.id,
        );
      } else if (s.t === "poly" && pts.length > 1) {
        // still being drawn: show the open edge
        add(line(pts, c, 3, "6 6"), select ? s.id : undefined);
      } else if (s.t === "rect" && s.at && s.b) {
        const [x1, y1] = s.at,
          [x2, y2] = s.b;
        add(
          L.polygon(
            [
              [x1, y1],
              [x1, y2],
              [x2, y2],
              [x2, y1],
            ],
            { color: c, weight: 3, fillOpacity: 0.14, interactive: select },
          ),
          s.id,
        );
      } else if (s.t === "circle" && s.at) {
        if (s.r) {
          add(
            L.circle(s.at, {
              radius: s.r,
              color: c,
              weight: 3,
              fillOpacity: 0.14,
              interactive: select,
            }),
            s.id,
          );
        } else {
          // first tap placed: show where the centre is
          add(L.circleMarker(s.at, { radius: 6, color: c, fillOpacity: 1 }), s.id);
        }
      } else if (s.t === "arrow") {
        if (pts.length > 1) add(line(pts, c, 3), select ? s.id : undefined);
        hit(pts, s.id);
        const head = arrowHead(pts, px(20));
        if (head)
          add(
            L.polygon(head, { color: c, weight: 1, fillOpacity: 1, interactive: select }),
            s.id,
          );
      } else if (s.t === "flight" && pts.length > 1) {
        // white base with red dashes on top, circle at the start (origin) and
        // an arrowhead at the end (destination)
        add(
          L.polyline(pts, {
            color: FLIGHT.white,
            weight: 4,
            lineCap: "butt",
            interactive: select,
          }),
          select ? s.id : undefined,
        );
        add(
          L.polyline(pts, {
            color: FLIGHT.red,
            weight: 4,
            dashArray: "12 12",
            lineCap: "butt",
            interactive: false,
          }),
        );
        hit(pts, s.id);
        const head = arrowHead(pts, px(22));
        if (head)
          add(
            L.polygon(head, {
              color: FLIGHT.white,
              weight: 1,
              fillColor: FLIGHT.white,
              fillOpacity: 1,
              interactive: select,
            }),
            s.id,
          );
        add(
          L.circleMarker(pts[0], {
            radius: 8,
            color: "#0c0d10",
            weight: 2,
            fillColor: FLIGHT.white,
            fillOpacity: 1,
            interactive: select,
          }),
          select ? s.id : undefined,
        );
      } else if (s.t === "text" && s.at) {
        add(
          L.marker(s.at, {
            icon: badge(s.text ?? "", c, "pinText"),
            interactive: select,
          }),
          s.id,
        );
      } else if (s.t === "mark" && s.at) {
        // Strategy markers: Enemy = head on red, Teammate = heads on green,
        // Team Drop = parachute, AirDrop = parachute with crate (on the
        // picked colour); Rotation keeps its letter badge.
        const glyph = markSvg[s.kind ?? ""];
        add(
          L.marker(s.at, {
            icon: glyph
              ? L.divIcon({
                  className: "pinWrap",
                  html: `<span class="pin pinMark pinMarkIcon" style="--c:${esc(markBg[s.kind ?? ""] ?? c)}">${glyph}</span>`,
                  iconSize: [0, 0],
                })
              : badge(markLabel[s.kind ?? ""] ?? "•", c, "pinMark"),
            interactive: select,
          }),
          s.id,
        );
      }
    }

    // Knowledge markers: shown while their kind is switched on in the
    // Knowledge tab. Each kind carries its own logo (a car for Vehicle spawn
    // spots, a ship for Boat, a garage for Garage, a target for Recall, ...);
    // unknown kinds fall back to their first letter. In Modify mode the
    // markers can be tapped to pick the one to move (the picked one is
    // highlighted).
    const pickMode = tool === "knowMod";
    {
      for (const k of spots) {
        if (!showSpots.includes(k.kind)) continue;
        const glyph = knowSvg[k.kind];
        const picked = pickSpot === k.id ? " pinPicked" : "";
        const mk = L.marker(k.at, {
          icon: glyph
            ? L.divIcon({
                className: "pinWrap",
                html: `<span class="pin pinKnow${picked}">${glyph}</span>`,
                iconSize: [0, 0],
              })
            : badge(k.kind[0], "#0c0d10", "pinKnow" + picked),
          interactive: select || pickMode,
        });
        if (pickMode)
          mk.on("click", (e) => {
            L.DomEvent.stopPropagation(e as unknown as Event);
            live.current.onSpotPick(k.id);
          });
        add(mk, k.id);
      }
    }

    // While zoomed in, every tool that is not a drag-drawing tool can move
    // the map by dragging.
    const canPan = zoomed && !DRAG_TOOLS.includes(tool);
    // With the Zone tool the circles are dragged by their outline, so the
    // map box keeps the touch to itself (no page scroll during the drag).
    const ringTool = tool === "zone" && rings.some((r) => r.on !== false);
    const cursor =
      tool === "select" || pickMode
        ? "pointer"
        : ringTool
          ? "move"
          : DRAG_TOOLS.includes(tool)
            ? "crosshair"
            : canPan || tool === "pan"
              ? "grab"
              : "crosshair";
    el.current!.style.cursor = cursor;
    // Drag-drawing tools need the touch to stay on the map; every other tool
    // lets vertical swipes scroll the page (and blocks zoom on the map).
    // While zoomed in, a drag moves the map instead of scrolling.
    el.current!.style.touchAction =
      DRAG_TOOLS.includes(tool) || canPan || ringTool ? "none" : "pan-y";
  }, [shapes, spots, tool, grid, zones, rings, selRing, showSpots, pickSpot, src, zoomTick]);

  // Built-in knowledge layer. Every map ships with real knowledge data
  // (vehicle/boat/garage/hovercraft/recall spawns, building locations, named
  // compounds and building clusters). A kind is drawn while it is ticked in
  // the Info tab. Named compounds follow the zoom level of the map (1 =
  // whole map, 5 = closest): big regions only at the whole-map view, small
  // compounds once zoomed in; spawns, buildings and clusters always show.
  // Moved markers follow this plan's edits; erased ones stay hidden.
  useEffect(() => {
    const group = know.current,
      m = map.current;
    if (!group || !m) return;
    group.clearLayers();
    if (!builtin?.length) return;
    const select = tool === "select",
      pickMode = tool === "knowMod";
    const lvl = zoomLevel(
      m.getZoom(),
      m.getBoundsZoom(L.latLngBounds([0, 0], [SIZE, SIZE])),
      MAX_ZOOM,
    );
    // Erase removes the marker from this plan; Modify picks it to be moved.
    const wire = (layer: L.Layer, id: string) => {
      if (select)
        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e as unknown as Event);
          if (skipClickRef.current) {
            skipClickRef.current = false;
            return;
          }
          live.current.remove(id);
        });
      else if (pickMode)
        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e as unknown as Event);
          live.current.onSpotPick(id);
        });
      group.addLayer(layer);
    };
    for (const b of builtin) {
      if (!showSpots.includes(b.kind)) continue;
      if (spotOff(knowEdits, b.id)) continue;
      if (focusSpot !== b.id && !withinZoom(b, lvl)) continue;
      const at = spotAt(b, knowEdits);
      const picked = pickSpot === b.id || focusSpot === b.id ? " pinPicked" : "";
      const interactive = select || pickMode;

      if (b.kind === "Compound" && b.poly && b.poly.length > 2) {
        // Named compound area: thin dashed outline with its name at the
        // centre. A moved compound shifts its whole outline.
        const dy = at[0] - b.at[0],
          dx = at[1] - b.at[1];
        const outline = b.poly.map(
          ([y, x]) => [y + dy, x + dx] as Point,
        );
        wire(
          L.polygon(outline, {
            color: "#ffffff",
            weight: 1.25,
            opacity: 0.9,
            dashArray: "5 5",
            fillColor: "#ffffff",
            fillOpacity: 0.1,
            interactive,
          }),
          b.id,
        );
        wire(
          L.marker(at, {
            icon: L.divIcon({
              className: "pinWrap",
              html: `<span class="pin pinComp${picked}">${esc(b.name ?? "Compound")}</span>`,
              iconSize: [0, 0],
            }),
            interactive,
          }),
          b.id,
        );
        continue;
      }

      if (b.kind === "Cluster") {
        // Cluster: rounded badge with the building count of the group.
        wire(
          L.marker(at, {
            icon: L.divIcon({
              className: "pinWrap",
              html: `<span class="pin pinKnow pinSm pinCluster${picked}">${knowSvg.Cluster}<b>${b.count ?? 1}</b></span>`,
              iconSize: [0, 0],
            }),
            interactive,
          }),
          b.id,
        );
        continue;
      }

      // Spawn points and building locations: small badge with the kind's
      // icon (buildings show their name as a tooltip).
      const glyph = knowSvg[b.kind];
      const title = b.name
        ? ` title="${esc(b.name)}${b.type && b.type !== b.name ? " — " + esc(b.type) : ""}"`
        : "";
      wire(
        L.marker(at, {
          icon: glyph
            ? L.divIcon({
                className: "pinWrap",
                html: `<span class="pin pinKnow pinSm${picked}"${title}>${glyph}</span>`,
                iconSize: [0, 0],
              })
            : badge(b.kind[0], "#0c0d10", "pinKnow pinSm" + picked),
          interactive,
        }),
        b.id,
      );
    }
  }, [
    builtin,
    knowEdits,
    showSpots,
    pickSpot,
    focusSpot,
    tool,
    src,
    zoomed,
    zoomTick,
  ]);

  // Run a requested fullscreen zoom step after the overlays have been redrawn
  // for the current plan (Leaflet moves them along with the zoom animation).
  useEffect(() => {
    if (zoom) live.current.zoom(zoom.f);
  }, [zoom]);

  return <div ref={el} className="plannerMap" aria-label="Map canvas" />;
}
