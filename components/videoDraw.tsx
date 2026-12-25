"use client";
import { useRef, useState } from "react";
import type React from "react";
import { Ring, Shape, markLabel, ringRoom } from "@/lib/work";
import { markBg, markSvg } from "@/lib/knowIcons";

// Replay Review annotation layer: the Map Planner's drawing tools (route,
// pencil, line, polygon, rectangle, circle, arrow, flight path, text, erase,
// markers and the nested Zone circles) drawn over the video frame. It is a
// plain SVG layer sized to the visible video picture, so the drawings stay
// glued to the frame at any size (inline, fullscreen, phone or desktop).
//
// Points are stored like the Map Planner's: [y, x] in "world" units on an
// isotropic grid where the longer side of the frame is 1024 units (so the
// same Shape / Ring format is reused and circles stay round on any video).
export type Point = [number, number];
type PX = [number, number];
export const DRAG_TOOLS = [
  "pencil",
  "line",
  "poly",
  "rect",
  "circle",
  "arrow",
  "flight",
];
const FLIGHT = { red: "#d92b2b", white: "#ffffff" };
const FONT = "'Barlow Condensed', sans-serif";

// World size of a frame with the given pixel size: the longer side is 1024.
export function worldOf(w: number, h: number) {
  if (w > 0 && h > 0) {
    const a = w / h;
    return a >= 1 ? { xw: 1024, yh: 1024 / a } : { xw: 1024 * a, yh: 1024 };
  }
  return { xw: 1024, yh: 576 };
}

const segDist = (p: PX, a: PX, b: PX) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
const polyDist = (p: PX, pts: PX[], closed: boolean) => {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++)
    d = Math.min(d, segDist(p, pts[i - 1], pts[i]));
  if (closed && pts.length > 2)
    d = Math.min(d, segDist(p, pts[pts.length - 1], pts[0]));
  return d;
};
const insidePoly = (p: PX, pts: PX[]) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i],
      [xj, yj] = pts[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)
      c = !c;
  }
  return c;
};
// Twice-the-area shoelace helper (world units) to reject accidental tiny lassos.
const area2 = (pts: Point[]) => {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a);
};
const arrowHead = (pts: PX[], len = 20): PX[] | null => {
  const n = pts.length;
  if (n < 2) return null;
  const [x2, y2] = pts[n - 1],
    [x1, y1] = pts[n - 2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (d: number): PX => [
    x2 - len * Math.cos(a + d),
    y2 - len * Math.sin(a + d),
  ];
  return [[x2, y2], p(0.42), p(-0.42)];
};
const rectPts = (a: PX, b: PX): PX[] => [
  a,
  [a[0], b[1]],
  b,
  [b[0], a[1]],
];

export default function VideoDraw({
  shapes,
  rings,
  selRing,
  tool,
  color,
  grid,
  w,
  h,
  turn = 0,
  onTap,
  onDraw,
  onCreate,
  onRemove,
  onRemoveRing,
  ringBegin,
  ringMove,
}: {
  shapes: Shape[];
  rings: Ring[];
  selRing: number | null;
  // Active tool id: "pan" = no tool (the layer lets every touch through to
  // the video / player), "select" = Erase, "zone" = move the circles, "mark:*"
  // = place a marker, anything else = drawing tool.
  tool: string;
  color: string;
  grid: boolean;
  w: number;
  h: number;
  // Quarter turns the layer is rotated by (the video is turned). Labels and
  // markers are counter-rotated around their anchor so they stay upright
  // and readable while still pointing at the right spot.
  turn?: number;
  onTap: (p: Point) => void;
  onDraw: (pts: Point[]) => void;
  onCreate: (kind: string, pts: Point[]) => void;
  onRemove: (id: string) => void;
  onRemoveRing: (i: number) => void;
  ringBegin: () => void;
  ringMove: (rings: Ring[]) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{
    pen: number;
    kind: string;
    from: Point;
    at: PX;
    moved: number;
  } | null>(null);
  const ringDrag = useRef<{
    pen: number;
    k: number;
    from: Point;
    base: Ring[];
    began: boolean;
  } | null>(null);
  const [draft, setDraft] = useState<Shape | null>(null);
  // The same in-progress shape in a ref: pointer moves and the final release
  // can arrive faster than React re-renders, so the gesture logic reads the
  // ref and the state copy is only for showing the preview.
  const draftRef = useRef<Shape | null>(null);
  const live = (next: Shape | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const { xw, yh } = worldOf(w, h);
  const s = w > 0 && xw > 0 ? w / xw : 1; // screen px per world unit
  const active = tool !== "pan";
  const dragTool = DRAG_TOOLS.includes(tool);

  // Screen point -> overlay pixel. Uses the SVG's screen transform so it
  // stays right when the layer is rotated (the video can be turned by
  // quarter turns; the drawing layer is rotated with it).
  const local = (e: { clientX: number; clientY: number }): PX => {
    const el = svg.current;
    if (el) {
      const m = el.getScreenCTM();
      if (m) {
        const pt = el.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const q = pt.matrixTransform(m.inverse());
        return [q.x, q.y];
      }
    }
    const r = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: 1, height: 1 };
    return [
      ((e.clientX - r.left) / (r.width || 1)) * w,
      ((e.clientY - r.top) / (r.height || 1)) * h,
    ];
  };
  const world = (p: PX): Point => [
    Math.max(0, Math.min(yh, p[1] / s)),
    Math.max(0, Math.min(xw, p[0] / s)),
  ];

  // Index of the zone circle whose outline is nearest to the given overlay
  // pixel within ~18 px, or -1 (nearest wins, like the Map Planner).
  const ringAt = (p: PX): number => {
    let best = -1,
      bd = 18;
    for (let i = 0; i < rings.length; i++) {
      if (rings[i].on === false) continue;
      const d = Math.abs(
        Math.hypot(p[0] - rings[i].at[1] * s, p[1] - rings[i].at[0] * s) -
          rings[i].r * s,
      );
      if (d <= bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };

  // Topmost drawing under the pointer (Erase tool).
  const shapeAt = (p: PX): string | null => {
    for (let i = shapes.length - 1; i >= 0; i--) {
      const sh = shapes[i];
      const pts = (sh.pts ?? []).map(
        (q) => [q[1] * s, q[0] * s] as PX,
      );
      if (sh.t === "mark" || sh.t === "text") {
        if (!sh.at) continue;
        const c: PX = [sh.at[1] * s, sh.at[0] * s];
        const half = sh.t === "text" ? 26 : 20;
        if (Math.abs(p[0] - c[0]) <= half && Math.abs(p[1] - c[1]) <= half)
          return sh.id;
      } else if (sh.t === "circle" && sh.at) {
        const c: PX = [sh.at[1] * s, sh.at[0] * s];
        const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
        const r = (sh.r ?? 0) * s;
        if (Math.abs(d - r) <= 16 || d <= r) return sh.id;
      } else if (sh.t === "rect" && sh.at && sh.b) {
        const a: PX = [sh.at[1] * s, sh.at[0] * s],
          bb: PX = [sh.b[1] * s, sh.b[0] * s];
        const ring = rectPts(a, bb);
        if (insidePoly(p, ring) || polyDist(p, ring, true) <= 12)
          return sh.id;
      } else if (sh.t === "poly" && pts.length > 2) {
        if (insidePoly(p, pts) || polyDist(p, pts, true) <= 12) return sh.id;
      } else if (pts.length > 1) {
        if (polyDist(p, pts, false) <= 14) return sh.id;
      }
    }
    return null;
  };

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!active || drag.current || ringDrag.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const at = local(e);
    const p = world(at);
    if (tool === "select" || tool === "zone") {
      const k = ringAt(at);
      if (k >= 0 && tool === "select") {
        onRemoveRing(k);
        return;
      }
      if (k >= 0) {
        ringDrag.current = {
          pen: e.pointerId,
          k,
          from: p,
          base: rings.map((r) => ({
            at: [r.at[0], r.at[1]] as Point,
            r: r.r,
            on: r.on,
          })),
          began: false,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
      if (tool === "select") {
        const id = shapeAt(at);
        if (id) onRemove(id);
        return;
      }
    }
    drag.current = {
      pen: e.pointerId,
      kind: tool,
      from: p,
      at,
      moved: 0,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    if (DRAG_TOOLS.includes(tool))
      live({ id: "draft", t: tool as Shape["t"], pts: [p, p], color });
  };

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const rd = ringDrag.current;
    if (rd && rd.pen === e.pointerId) {
      e.preventDefault();
      const p = world(local(e));
      const base = rd.base,
        k = rd.k;
      let dy = p[0] - rd.from[0],
        dx = p[1] - rd.from[1];
      // A circle must stay inside the one around it (same rule as the map).
      if (k > 0) {
        const par = base[k - 1],
          cur = base[k],
          room = ringRoom(par, cur);
        const vy = cur.at[0] + dy - par.at[0],
          vx = cur.at[1] + dx - par.at[1];
        const d = Math.hypot(vy, vx);
        if (d > room && d > 0) {
          const f = room / d;
          dy = par.at[0] + vy * f - cur.at[0];
          dx = par.at[1] + vx * f - cur.at[1];
        }
      }
      // The moving circles (and every inner one) stay on the video frame.
      let f = 1;
      for (let i = k; i < base.length; i++) {
        const [y, x] = base[i].at;
        if (dy > 0) f = Math.min(f, (yh - y) / dy);
        if (dy < 0) f = Math.min(f, y / -dy);
        if (dx > 0) f = Math.min(f, (xw - x) / dx);
        if (dx < 0) f = Math.min(f, x / -dx);
      }
      if (f < 1) {
        f = Math.max(0, f);
        dy *= f;
        dx *= f;
      }
      if (!rd.began) {
        rd.began = true;
        ringBegin();
      }
      ringMove(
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
    const d = drag.current;
    if (!d || d.pen !== e.pointerId) return;
    const at = local(e);
    d.moved = Math.max(d.moved, Math.hypot(at[0] - d.at[0], at[1] - d.at[1]));
    const cur = draftRef.current;
    if (!DRAG_TOOLS.includes(d.kind) || !cur) return;
    e.preventDefault();
    const p = world(at),
      a = d.from;
    if (d.kind === "line" || d.kind === "arrow" || d.kind === "flight")
      live({ id: "draft", t: d.kind as Shape["t"], pts: [a, p], color });
    else if (d.kind === "rect")
      live({ id: "draft", t: "rect", at: a, b: p, color });
    else if (d.kind === "circle")
      live({
        id: "draft",
        t: "circle",
        at: a,
        r: Math.min(1024, Math.hypot(p[0] - a[0], p[1] - a[1])),
        color,
      });
    else {
      // pencil / polygon lasso: collect points along the drag path
      const pts = cur.pts ?? [];
      const last = pts[pts.length - 1];
      const min = d.kind === "poly" ? 6 : 4; // world units
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < min) return;
      if (pts.length >= 400) return;
      live({ ...cur, pts: [...pts, p] });
    }
  };

  const up = (e: React.PointerEvent<SVGSVGElement>, cancel: boolean) => {
    const rd = ringDrag.current;
    if (rd && rd.pen === e.pointerId) {
      ringDrag.current = null;
      return;
    }
    const d = drag.current;
    if (!d || d.pen !== e.pointerId) return;
    drag.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    const dr = draftRef.current;
    live(null);
    if (cancel) return;
    if (!DRAG_TOOLS.includes(d.kind)) {
      // A plain tap (no real drag) with a tap tool: route point, text spot
      // or marker.
      if (d.moved <= 8) onTap(world(local(e)));
      return;
    }
    if (!dr) return;
    const pts = dr.pts;
    if (d.kind === "pencil") {
      if (!pts || pts.length < 2) return;
      let len = 0;
      for (let i = 1; i < pts.length; i++)
        len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (len >= 14) onDraw(pts);
    } else if (d.kind === "line" || d.kind === "arrow" || d.kind === "flight") {
      if (!pts || pts.length < 2) return;
      const a = pts[0],
        b = pts[pts.length - 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 8) onCreate(d.kind, [a, b]);
    } else if (d.kind === "circle") {
      if (dr.at && (dr.r ?? 0) >= 8)
        onCreate("circle", [dr.at, [dr.at[0], dr.at[1] + (dr.r ?? 0)]]);
    } else if (d.kind === "rect") {
      if (
        dr.at &&
        dr.b &&
        Math.abs(dr.b[0] - dr.at[0]) >= 8 &&
        Math.abs(dr.b[1] - dr.at[1]) >= 8
      )
        onCreate("rect", [dr.at, dr.b]);
    } else if (d.kind === "poly") {
      if (pts && pts.length >= 3 && area2(pts) >= 80) onCreate("poly", pts);
    }
  };

  // --- drawing (screen px space) ---------------------------------------------
  const P = (p: Point): PX => [p[1] * s, p[0] * s];

  const renderShape = (sh: Shape, key: string) => {
    const c = sh.color || "#ffbd22";
    const pts = (sh.pts ?? []).map(P);
    const stroke = { strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
    if (sh.t === "route") {
      if (pts.length > 1)
        return (
          <g key={key}>
            <polyline points={pts.map((q) => q.join(",")).join(" ")} stroke={c} strokeWidth={5} {...stroke} />
            <polyline
              className="routeFlow"
              points={pts.map((q) => q.join(",")).join(" ")}
              stroke="#fff"
              strokeOpacity={0.88}
              strokeWidth={5}
              strokeDasharray="14 12"
              {...stroke}
              fill="none"
            />
          </g>
        );
      if (pts.length === 1)
        return (
          <circle key={key} cx={pts[0][0]} cy={pts[0][1]} r={5} fill={c} stroke="#0c0d10" strokeWidth={2} />
        );
      return null;
    }
    if (sh.t === "pencil" && pts.length > 1)
      return (
        <polyline key={key} points={pts.map((q) => q.join(",")).join(" ")} stroke={c} strokeWidth={4} {...stroke} />
      );
    if (sh.t === "line" && pts.length > 1)
      return (
        <polyline key={key} points={pts.map((q) => q.join(",")).join(" ")} stroke={c} strokeWidth={3} {...stroke} />
      );
    if (sh.t === "poly" && pts.length > 2)
      return (
        <polygon
          key={key}
          points={pts.map((q) => q.join(",")).join(" ")}
          stroke={c}
          strokeWidth={3}
          fill={c}
          fillOpacity={0.16}
          strokeLinejoin="round"
        />
      );
    if (sh.t === "poly" && pts.length > 1)
      return (
        <polyline
          key={key}
          points={pts.map((q) => q.join(",")).join(" ")}
          stroke={c}
          strokeWidth={3}
          strokeDasharray="6 6"
          fill="none"
        />
      );
    if (sh.t === "rect" && sh.at && sh.b) {
      const ring = rectPts(P(sh.at), P(sh.b));
      return (
        <polygon
          key={key}
          points={ring.map((q) => q.join(",")).join(" ")}
          stroke={c}
          strokeWidth={3}
          fill={c}
          fillOpacity={0.14}
          strokeLinejoin="round"
        />
      );
    }
    if (sh.t === "circle" && sh.at) {
      const [cx, cy] = P(sh.at);
      return sh.r ? (
        <ellipse
          key={key}
          cx={cx}
          cy={cy}
          rx={sh.r * s}
          ry={sh.r * s}
          stroke={c}
          strokeWidth={3}
          fill={c}
          fillOpacity={0.14}
        />
      ) : (
        <circle key={key} cx={cx} cy={cy} r={6} fill={c} />
      );
    }
    if (sh.t === "arrow") {
      const head = arrowHead(pts, 20);
      return (
        <g key={key}>
          {pts.length > 1 && (
            <polyline points={pts.map((q) => q.join(",")).join(" ")} stroke={c} strokeWidth={3} {...stroke} />
          )}
          {head && (
            <polygon points={head.map((q) => q.join(",")).join(" ")} fill={c} stroke={c} strokeWidth={1} />
          )}
        </g>
      );
    }
    if (sh.t === "flight" && pts.length > 1) {
      const head = arrowHead(pts, 22);
      const line = pts.map((q) => q.join(",")).join(" ");
      return (
        <g key={key}>
          <polyline points={line} stroke={FLIGHT.white} strokeWidth={4} fill="none" strokeLinecap="butt" />
          <polyline
            points={line}
            stroke={FLIGHT.red}
            strokeWidth={4}
            strokeDasharray="12 12"
            fill="none"
            strokeLinecap="butt"
          />
          {head && (
            <polygon points={head.map((q) => q.join(",")).join(" ")} fill={FLIGHT.white} stroke={FLIGHT.white} strokeWidth={1} />
          )}
          <circle cx={pts[0][0]} cy={pts[0][1]} r={8} fill={FLIGHT.white} stroke="#0c0d10" strokeWidth={2} />
        </g>
      );
    }
    if (sh.t === "text" && sh.at) {
      const [x, y] = P(sh.at);
      const text = (sh.text ?? "").toUpperCase();
      const wid = Math.max(28, text.length * 10.5 + 18);
      return (
        <g
          key={key}
          transform={turn ? `rotate(${-turn * 90} ${x} ${y})` : undefined}
        >
          <rect
            x={x - wid / 2}
            y={y - 14}
            width={wid}
            height={28}
            rx={6}
            fill="#0c0d10"
            fillOpacity={0.9}
            stroke={c}
            strokeWidth={2}
          />
          <text
            x={x}
            y={y + 1}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={c}
            fontFamily={FONT}
            fontWeight={800}
            fontStyle="italic"
            fontSize={18}
            letterSpacing="0.4"
          >
            {text}
          </text>
        </g>
      );
    }
    if (sh.t === "mark" && sh.at) {
      const [x, y] = P(sh.at);
      const glyph = markSvg[sh.kind ?? ""];
      const bg = markBg[sh.kind ?? ""] ?? c;
      return (
        <g
          key={key}
          transform={turn ? `rotate(${-turn * 90} ${x} ${y})` : undefined}
        >
          <circle cx={x} cy={y} r={15} fill={bg} stroke="#0c0d10" strokeWidth={2} />
          {glyph ? (
            <g
              transform={`translate(${x - 8.5} ${y - 8.5})`}
              style={{ color: "#fff" }}
              dangerouslySetInnerHTML={{ __html: glyph }}
            />
          ) : (
            <text
              x={x}
              y={y + 1}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="#0c0d10"
              fontFamily={FONT}
              fontWeight={800}
              fontStyle="italic"
              fontSize={17}
            >
              {markLabel[sh.kind ?? ""] ?? "•"}
            </text>
          )}
        </g>
      );
    }
    return null;
  };

  const all = draft ? [...shapes, draft] : shapes;

  return (
    <div
      className={
        "vd" +
        (active ? " on" : "") +
        (dragTool ? " drawing" : "") +
        (tool === "select" ? " erasing" : "") +
        (tool === "zone" ? " zoning" : "")
      }
      aria-hidden={!active}
    >
      <svg
        ref={svg}
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => up(e, false)}
        onPointerCancel={(e) => up(e, true)}
      >
        {grid && (
          <g stroke="rgba(255,255,255,.22)" strokeWidth={1}>
            {Array.from({ length: 9 }, (_, i) => {
              const v = i / 8;
              return (
                <g key={i}>
                  <line x1={v * w} y1={0} x2={v * w} y2={h} />
                  <line x1={0} y1={v * h} x2={w} y2={v * h} />
                </g>
              );
            })}
          </g>
        )}
        {rings.map((r, i) => {
          if (r.on === false) return null;
          const [cy, cx] = [r.at[0] * s, r.at[1] * s];
          const picked = selRing === i + 1;
          return (
            <g key={`ring${i}`}>
              {picked && (
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={r.r * s}
                  ry={r.r * s}
                  fill="none"
                  stroke="#ffbd22"
                  strokeOpacity={0.35}
                  strokeWidth={6}
                />
              )}
              <ellipse
                cx={cx}
                cy={cy}
                rx={r.r * s}
                ry={r.r * s}
                fill="none"
                stroke={picked ? "#ffbd22" : "#ffffff"}
                strokeWidth={1.25}
              />
              <g transform={turn ? `rotate(${-turn * 90} ${cx} ${cy})` : undefined}>
                <circle cx={cx} cy={cy} r={11} fill="#fff" stroke="#0c0d10" strokeWidth={2} />
                <text
                  x={cx}
                  y={cy + 0.5}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#0c0d10"
                  fontFamily={FONT}
                  fontWeight={800}
                  fontSize={13}
                >
                  {i + 1}
                </text>
              </g>
            </g>
          );
        })}
        {all.map((sh, i) => renderShape(sh, sh.id + i))}
      </svg>
    </div>
  );
}
