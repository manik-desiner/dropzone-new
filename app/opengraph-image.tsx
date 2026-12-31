import { ImageResponse } from "next/og";

// The picture shown when the site link is shared (WhatsApp, Discord, X,
// iMessage, Facebook...). Next.js serves this at /opengraph-image and adds
// the og:image / twitter:image tags pointing at it (see lib/siteUrl.ts for
// the absolute address used in those tags).
export const alt = "Dropzone — PUBG Mobile & BGMI Training Hub";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const chips = ["Map Planner", "Match Stats", "Replay Review", "Team Discussion"];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 76px",
          background:
            "linear-gradient(135deg, #0c0d10 0%, #17191e 52%, #33270d 100%)",
          color: "#fafafa",
          fontFamily: "sans-serif",
        }}
      >
        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 18,
              height: 34,
              background: "#ffbd22",
              borderRadius: 5,
            }}
          />
          <div style={{ display: "flex", fontSize: 40, fontWeight: 800 }}>
            <span style={{ color: "#fafafa" }}>DROP</span>
            <span style={{ color: "#ffbd22" }}>ZONE</span>
          </div>
        </div>

        {/* Headline */}
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              display: "flex",
              fontSize: 76,
              fontWeight: 800,
              lineHeight: 1.05,
            }}
          >
            PUBG Mobile &amp; BGMI Training Hub
          </div>
          <div style={{ display: "flex", fontSize: 30, color: "#c9ccd3" }}>
            Plan squad rotations, track match stats and review gameplay — free.
          </div>
        </div>

        {/* Feature chips */}
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {chips.map((c) => (
            <div
              key={c}
              style={{
                display: "flex",
                padding: "10px 20px",
                border: "2px solid #ffbd22",
                borderRadius: 999,
                fontSize: 24,
                fontWeight: 700,
                color: "#ffbd22",
                background: "rgba(255, 189, 34, 0.08)",
              }}
            >
              {c}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
