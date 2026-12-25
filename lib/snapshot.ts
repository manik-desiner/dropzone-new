import { Work, mapImage, markLabel } from "./work";
import { markGlyph } from "./knowIcons";
import {
  BuiltinMarker,
  KnowEdits,
  spotAt,
  spotOff,
  withinZoom,
} from "./knowledge";

const S = 1024;

export type ExportKnowledge = {
  // Built-in knowledge data of the plan's map.
  builtin?: BuiltinMarker[];
  // Kinds switched on in the Info tab.
  kinds?: string[];
  knowEdits?: KnowEdits;
};

// Renders the map + every drawing to a PNG and downloads it.
export async function downloadImage(w: Work, know?: ExportKnowledge) {
  const img = new Image();
  img.src = mapImage(w.map);
  await img.decode().catch(() => undefined);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const g = canvas.getContext("2d");
  if (!g) return;
  if (img.naturalWidth) g.drawImage(img, 0, 0, S, S);

  const dot = (x: number, y: number, r: number, fill: string, text: string) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = "#0c0d10";
    g.stroke();
    if (text) {
      g.fillStyle = fill === "#0c0d10" ? "#fff" : "#0c0d10";
      g.font = `italic 800 ${Math.round(r * 1.15)}px "Barlow Condensed", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, x, y + 1);
    }
  };

  // Knowledge markers: the same logo badges shown on the map (a car for
  // Vehicle spawn spots, a ship for Boat, a house for Garage, a target for
  // Recall, a crate as fallback), drawn from the lucide icon paths.
  type Glyph = { d: string[]; c: [number, number, number][] };
  const G: Record<string, Glyph> = {
    Vehicle: {
      d: [
        "M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2",
        "M9 17h6",
      ],
      c: [
        [7, 17, 2],
        [17, 17, 2],
      ],
    },
    Boat: {
      d: [
        "M12 10.189V14",
        "M12 2v3",
        "M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6",
        "M19.38 20A11.6 11.6 0 0 0 21 14l-8.188-3.639a2 2 0 0 0-1.624 0L3 14a11.6 11.6 0 0 0 2.81 7.76",
        "M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1",
      ],
      c: [],
    },
    Garage: {
      d: [
        "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8",
        "M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
      ],
      c: [],
    },
    Recall: {
      d: ["M2 12h3", "M19 12h3", "M12 2v3", "M12 19v3"],
      c: [
        [12, 12, 7],
        [12, 12, 3],
      ],
    },
  };
  G.Ship = G.Boat;
  G.Building = G.Garage;
  G.Hovercraft = {
    d: [
      "M3 14h16l-2.5 4h-9L3 14Z",
      "M14 9.5 11 12",
      "M2 21c1.5.7 3 .7 4.5 0s3-.7 4.5 0 3 .7 4.5 0 3-.7 4.5 0",
    ],
    c: [[17, 7, 3]],
  };
  G.Cluster = {
    d: [
      "M4.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 3 18.5v-4A1.5 1.5 0 0 1 4.5 13Z",
      "M15.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5Z",
      "M10 4h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 14 11h-4a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 10 4Z",
    ],
    c: [],
  };
  const crate: Glyph = {
    d: [
      "M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z",
      "m3.3 7 8.7 5 8.7-5",
      "M12 22V12",
    ],
    c: [],
  };
  const knowBadge = (x: number, y: number, kind: string) => {
    const half = 20; // badge half-size on the 1024-px exported map, so the
    // logo stays readable when the full-size image is opened
    g.beginPath();
    g.roundRect(x - half, y - half, half * 2, half * 2, 6);
    g.fillStyle = "#f4f4f5";
    g.fill();
    g.lineWidth = 3.5;
    g.strokeStyle = "#0c0d10";
    g.stroke();
    const gl = G[kind] ?? crate,
      s = 1; // the lucide icons are drawn on a 24-unit grid with a ~2px stroke
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.translate(-12, -12);
    g.strokeStyle = "#0c0d10";
    g.lineWidth = 2.4 / s;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const d of gl.d) g.stroke(new Path2D(d));
    for (const [cx, cy, r] of gl.c) {
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  };

  // Draws one of the G glyphs centred on (x, y), scaled by s.
  const glyph = (gl: Glyph, x: number, y: number, s: number, color: string) => {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.translate(-12, -12);
    g.strokeStyle = color;
    g.lineWidth = 2.4 / s;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const d of gl.d) g.stroke(new Path2D(d));
    for (const [cx, cy, r] of gl.c) {
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  };

  if (w.knowledge.length) {
    for (const k of w.knowledge) knowBadge(k.at[1], k.at[0], k.kind);
  }

  // Built-in knowledge switched on in the Knowledge tab: compounds (dashed
  // outline + name), clusters (pill with the building count) and small pins
  // for spawn points and buildings.
  const kinds = know?.kinds ?? [];
  const builtin = (know?.builtin ?? []).filter(
    (b) =>
      kinds.includes(b.kind) &&
      !spotOff(know?.knowEdits, b.id) &&
      withinZoom(b, 1),
  );
  const at = (b: BuiltinMarker) => spotAt(b, know?.knowEdits);
  for (const b of builtin) {
    if (b.kind !== "Compound" || !b.poly || b.poly.length < 3) continue;
    const [cy, cx] = at(b);
    const dy = cy - b.at[0],
      dx = cx - b.at[1];
    g.beginPath();
    b.poly.forEach(([y, x], i) =>
      i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy),
    );
    g.closePath();
    g.fillStyle = "rgba(255,255,255,0.1)";
    g.fill();
    g.save();
    g.strokeStyle = "#ffffff";
    g.globalAlpha = 0.9;
    g.lineWidth = 1.75;
    g.setLineDash([6, 6]);
    g.stroke();
    g.restore();
  }
  for (const b of builtin) {
    const [y, x] = at(b);
    if (b.kind === "Compound") {
      if (!b.poly || b.poly.length < 3) continue;
      const label = b.name || "Compound";
      g.font = `italic 800 18px "Barlow Condensed", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const tw = g.measureText(label).width + 14;
      g.beginPath();
      g.roundRect(x - tw / 2, y - 11, tw, 22, 5);
      g.fillStyle = "rgba(12,13,16,0.8)";
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.65)";
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = "#fff";
      g.fillText(label, x, y + 1);
      continue;
    }
    if (b.kind === "Cluster") {
      // Rounded pill: cluster icon + building count.
      g.beginPath();
      g.roundRect(x - 17, y - 13, 34, 26, 13);
      g.fillStyle = "#f4f4f5";
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = "#0c0d10";
      g.stroke();
      glyph(G.Cluster, x - 6, y, 0.62, "#0c0d10");
      g.fillStyle = "#0c0d10";
      g.font = `italic 800 16px "Barlow Condensed", sans-serif`;
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.fillText(String(b.count ?? 1), x + 1, y + 1);
      continue;
    }
    // Spawn points and buildings: small badge with the kind's icon.
    const half = 13;
    g.beginPath();
    g.roundRect(x - half, y - half, half * 2, half * 2, 4);
    g.fillStyle = "#f4f4f5";
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = "#0c0d10";
    g.stroke();
    glyph(G[b.kind] ?? crate, x, y, 0.72, "#0c0d10");
  }

  for (const s of w.shapes) {
    const c = s.color || "#ffbd22",
      pts = s.pts ?? [];
    g.strokeStyle = c;
    g.fillStyle = c;
    g.lineWidth = 3.5;
    g.lineCap = "round";
    g.lineJoin = "round";
    const path = (p: [number, number][], close = false) => {
      g.beginPath();
      p.forEach(([y, x], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (close) g.closePath();
    };
    if (s.t === "route" && pts.length > 1) {
      // Thick coloured line with light dashes on top, like the planner's
      // animated route (the export is a still image, so it shows one frame).
      g.lineWidth = 6;
      path(pts);
      g.stroke();
      g.save();
      g.strokeStyle = "#ffffff";
      g.globalAlpha = 0.88;
      g.lineWidth = 6;
      g.setLineDash([15, 13]);
      path(pts);
      g.stroke();
      g.restore();
    } else if (s.t === "route" && pts.length === 1) {
      g.beginPath();
      g.arc(pts[0][1], pts[0][0], 6, 0, Math.PI * 2);
      g.fillStyle = c;
      g.fill();
    } else if (s.t === "pencil" || s.t === "line") {
      path(pts);
      g.stroke();
    } else if (s.t === "poly" && pts.length > 2) {
      path(pts, true);
      g.globalAlpha = 0.16;
      g.fill();
      g.globalAlpha = 1;
      g.stroke();
    } else if (s.t === "rect" && s.at && s.b) {
      const [x1, y1] = s.at,
        [x2, y2] = s.b;
      g.beginPath();
      g.rect(Math.min(y1, y2), Math.min(x1, x2), Math.abs(y2 - y1), Math.abs(x2 - x1));
      g.globalAlpha = 0.14;
      g.fill();
      g.globalAlpha = 1;
      g.stroke();
    } else if (s.t === "circle" && s.at) {
      g.beginPath();
      g.arc(s.at[1], s.at[0], s.r ?? 0, 0, Math.PI * 2);
      g.globalAlpha = 0.14;
      g.fill();
      g.globalAlpha = 1;
      g.stroke();
    } else if (s.t === "arrow" && pts.length > 1) {
      path(pts);
      g.stroke();
      const [y2, x2] = pts[pts.length - 1],
        [y1, x1] = pts[pts.length - 2],
        a = Math.atan2(y2 - y1, x2 - x1),
        len = 26;
      g.beginPath();
      g.moveTo(x2, y2);
      g.lineTo(x2 - len * Math.cos(a - 0.42), y2 - len * Math.sin(a - 0.42));
      g.lineTo(x2 - len * Math.cos(a + 0.42), y2 - len * Math.sin(a + 0.42));
      g.closePath();
      g.fill();
    } else if (s.t === "flight" && pts.length > 1) {
      const W = "#ffffff", R = "#d92b2b";
      path(pts);
      g.lineWidth = 4;
      g.strokeStyle = W;
      g.stroke();
      g.setLineDash([12, 12]);
      g.strokeStyle = R;
      g.stroke();
      g.setLineDash([]);
      // circle at the start (origin)
      g.beginPath();
      g.arc(pts[0][1], pts[0][0], 8, 0, Math.PI * 2);
      g.fillStyle = W;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = "#0c0d10";
      g.stroke();
      // arrowhead at the end (destination)
      const [ey, ex] = pts[pts.length - 1],
        [sy, sx] = pts[pts.length - 2],
        ang = Math.atan2(ey - sy, ex - sx),
        len = 26;
      g.beginPath();
      g.moveTo(ex, ey);
      g.lineTo(ex - len * Math.cos(ang - 0.42), ey - len * Math.sin(ang - 0.42));
      g.lineTo(ex - len * Math.cos(ang + 0.42), ey - len * Math.sin(ang + 0.42));
      g.closePath();
      g.fillStyle = W;
      g.fill();
    } else if (s.t === "text" && s.at) {
      const label = s.text ?? "";
      g.font = `italic 800 26px "Barlow Condensed", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const wdt = g.measureText(label).width + 16;
      g.fillStyle = "#0c0d10d9";
      g.fillRect(s.at[1] - wdt / 2, s.at[0] - 17, wdt, 34);
      g.strokeStyle = c;
      g.lineWidth = 2;
      g.strokeRect(s.at[1] - wdt / 2, s.at[0] - 17, wdt, 34);
      g.fillStyle = c;
      g.fillText(label, s.at[1], s.at[0] + 1);
    } else if (s.t === "mark" && s.at) {
      // Strategy markers: same symbols as on the planner map (head on red
      // for Enemy, heads on green for Teammate, parachute for Team Drop,
      // parachute + crate for AirDrop); Rotation keeps its letter.
      const m = markGlyph[s.kind ?? ""];
      if (m) {
        const x = s.at[1],
          y = s.at[0],
          r = 15;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fillStyle = m.bg ?? c;
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = "#0c0d10";
        g.stroke();
        g.save();
        g.translate(x, y);
        g.scale(0.95, 0.95);
        g.translate(-12, -12);
        g.strokeStyle = "#fff";
        g.lineWidth = 2.6 / 0.95;
        g.lineCap = "round";
        g.lineJoin = "round";
        for (const d of m.g.d) g.stroke(new Path2D(d));
        for (const [cx2, cy2, r2] of m.g.c) {
          g.beginPath();
          g.arc(cx2, cy2, r2, 0, Math.PI * 2);
          g.stroke();
        }
        g.restore();
      } else dot(s.at[1], s.at[0], 15, c, markLabel[s.kind ?? ""] ?? "•");
    }
  }

  g.strokeStyle = "#fff";
  g.lineWidth = 3;
  for (const z of w.zones) {
    if (!z.on || !z.r) continue;
    g.beginPath();
    g.arc(z.at[1], z.at[0], z.r, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "#fff";
    g.font = `italic 800 22px "Barlow Condensed", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(z.n), z.at[1], z.at[0]);
  }
  // Zone tool: nested circles, same thin white outline as on the map.
  g.lineWidth = 2;
  for (const r of w.rings ?? []) {
    if (r.on === false) continue;
    g.beginPath();
    g.arc(r.at[1], r.at[0], r.r, 0, Math.PI * 2);
    g.stroke();
  }

  const a = document.createElement("a");
  a.download = `${(w.title || "strategy").replace(/[^\w-]+/g, "-").slice(0, 40)}.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
}
