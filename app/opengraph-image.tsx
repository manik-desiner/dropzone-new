import { ImageResponse } from "next/og";

// The picture shown when the site link is shared (WhatsApp, Discord, X,
// iMessage, Facebook, Instagram DMs...). Next.js serves this at
// /opengraph-image and adds the og:image / twitter:image tags pointing at it
// (see lib/siteUrl.ts for the absolute address used in those tags).
//
// Sized 1200x630 (the standard 1.91:1 link card), but ALL content is kept
// inside the central ~630px square: Instagram and some other apps crop link
// images to a square thumbnail, so centring everything means the same brand,
// headline and features are visible in both the wide card (WhatsApp) and the
// square crop (Instagram).
export const alt = "Dropzone — PUBG Mobile & BGMI Training Hub";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const chips = ["Map Planner", "Match Stats", "Replay Review", "Team Talk"];
const gold = "#ffbd22";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 26,
          background:
            "linear-gradient(135deg, #0c0d10 0%, #17191e 50%, #33270d 100%)",
          color: "#fafafa",
          fontFamily: "sans-serif",
          textAlign: "center",
        }}
      >
        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 16,
              height: 32,
              background: gold,
              borderRadius: 4,
            }}
          />
          <div style={{ display: "flex", fontSize: 38, fontWeight: 800 }}>
            <span style={{ color: "#fafafa" }}>DROP</span>
            <span style={{ color: gold }}>ZONE</span>
          </div>
        </div>

        {/* Headline (kept narrow enough for the 630px square crop) */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            fontSize: 58,
            fontWeight: 800,
            lineHeight: 1.08,
          }}
        >
          <span>PUBG Mobile &amp; BGMI</span>
          <span style={{ color: gold }}>Training Hub</span>
        </div>

        <div
          style={{
            display: "flex",
            fontSize: 27,
            color: "#c9ccd3",
          }}
        >
          Plan rotations. Track stats. Review clips.
        </div>

        {/* Feature chips */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {chips.map((c) => (
            <div
              key={c}
              style={{
                display: "flex",
                padding: "7px 15px",
                border: `2px solid ${gold}`,
                borderRadius: 999,
                fontSize: 19,
                fontWeight: 700,
                color: gold,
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
