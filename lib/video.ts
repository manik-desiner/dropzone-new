// Replay Review: turns a YouTube or Kick link into an embeddable player.
// Both live streams and normal videos are supported; the link itself tells
// us which one it is.
export type VideoSource = {
  site: "YouTube" | "Kick";
  live: boolean;
  // Short badge text, e.g. "YouTube · live video".
  label: string;
  embedUrl: string;
};
export type VideoLink =
  | { ok: true; source: VideoSource }
  | { ok: false; error: string };

const YT_ID = /^[A-Za-z0-9_-]{6,20}$/;
const YT_CHANNEL = /^UC[A-Za-z0-9_-]{10,30}$/;
const KICK_CHANNEL = /^[A-Za-z0-9_]{3,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// kick.com paths that are not channel names.
const KICK_RESERVED = new Set([
  "categories",
  "browse",
  "following",
  "search",
  "video",
  "videos",
  "clips",
  "dashboard",
  "settings",
]);

function yt(id: string, live: boolean): VideoLink {
  return {
    ok: true,
    source: {
      site: "YouTube",
      live,
      label: live ? "YouTube · live video" : "YouTube · video",
      embedUrl: `https://www.youtube.com/embed/${id}?rel=0&playsinline=1`,
    },
  };
}

function kick(embedUrl: string, live: boolean): VideoLink {
  return {
    ok: true,
    source: {
      site: "Kick",
      live,
      label: live ? "Kick · live channel" : "Kick · video",
      embedUrl,
    },
  };
}

const BAD_LINK: VideoLink = {
  ok: false,
  error:
    "That does not look like a web link. Paste the full YouTube or Kick link.",
};

export function parseVideoLink(raw: string): VideoLink {
  const text = String(raw ?? "").trim();
  if (!text)
    return { ok: false, error: "Paste a YouTube or Kick link first." };
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`,
    );
  } catch {
    return BAD_LINK;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = url.pathname
    .split("/")
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));

  // ---------- YouTube ----------
  if (host === "youtu.be") {
    const id = parts[0] ?? "";
    if (YT_ID.test(id)) return yt(id, false);
    return { ok: false, error: "That YouTube link has no video in it." };
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const first = parts[0] ?? "";
    if (first === "watch") {
      const v = url.searchParams.get("v") ?? "";
      if (YT_ID.test(v)) return yt(v, false);
      return {
        ok: false,
        error: "That YouTube link has no video in it. Copy the link from the video itself.",
      };
    }
    if (first === "live" && YT_ID.test(parts[1] ?? "")) return yt(parts[1], true);
    if (first === "shorts" && YT_ID.test(parts[1] ?? "")) return yt(parts[1], false);
    if (first === "embed") {
      if (parts[1] === "live_stream") {
        const ch = url.searchParams.get("channel") ?? "";
        if (YT_CHANNEL.test(ch))
          return {
            ok: true,
            source: {
              site: "YouTube",
              live: true,
              label: "YouTube · live video",
              embedUrl: `https://www.youtube.com/embed/live_stream?channel=${ch}&playsinline=1`,
            },
          };
      }
      if (YT_ID.test(parts[1] ?? "")) return yt(parts[1], false);
    }
    if (first === "channel" && YT_CHANNEL.test(parts[1] ?? "")) {
      if (parts[2] === "live")
        return {
          ok: true,
          source: {
            site: "YouTube",
            live: true,
            label: "YouTube · live video",
            embedUrl: `https://www.youtube.com/embed/live_stream?channel=${parts[1]}&playsinline=1`,
          },
        };
    }
    return {
      ok: false,
      error:
        "That YouTube link is not a video or live stream. Open the video and copy its link (it contains “watch?v=” or “/live/”).",
    };
  }

  // ---------- Kick ----------
  if (host === "kick.com" || host === "player.kick.com") {
    const id = parts[0] ?? "";
    if (id === "video" && UUID.test(parts[1] ?? ""))
      return kick(`https://player.kick.com/video/${parts[1].toLowerCase()}`, false);
    if (parts[1] === "videos" && UUID.test(parts[2] ?? ""))
      return kick(`https://player.kick.com/video/${parts[2].toLowerCase()}`, false);
    if (parts[1] === "clips")
      return {
        ok: false,
        error:
          "Kick clips can't be embedded here. Use the channel link for a live stream or a Kick video link.",
      };
    if (
      KICK_CHANNEL.test(id) &&
      !KICK_RESERVED.has(id.toLowerCase()) &&
      (parts.length === 1 || (host === "player.kick.com" && parts.length === 1))
    )
      return kick(`https://player.kick.com/${id}`, true);
    return {
      ok: false,
      error:
        "That Kick link is not a live channel or video. Use kick.com/<channel> for a live channel, or the link of a Kick video.",
    };
  }

  return {
    ok: false,
    error:
      "Only YouTube and Kick links are supported. Paste a YouTube or Kick video or live stream link.",
  };
}
