// App theme: "dark" (default), "light", or "custom" (user-picked colours).
// The choice is kept in localStorage and applied to <html data-theme="…">
// plus inline CSS variables, so the whole UI recolours at once. A tiny inline
// script in app/layout.tsx runs the same logic before first paint.
export type ThemeMode = "dark" | "light" | "custom";
export type CustomTheme = { bg: string; accent: string; text: string };
export type ThemeChoice = { mode: ThemeMode; custom: CustomTheme };

export const THEME_KEY = "dropzone-theme";
export const DEFAULT_CUSTOM: CustomTheme = {
  bg: "#131a24",
  accent: "#ffbd22",
  text: "#f4f6fa",
};
export const DEFAULT_THEME: ThemeChoice = {
  mode: "dark",
  custom: DEFAULT_CUSTOM,
};
// Page background of the two fixed themes (used for the browser tab colour).
export const FIXED_BG: Record<"dark" | "light", string> = {
  dark: "#0c0d10",
  light: "#f2f3f5",
};

const HEX = /^#[0-9a-f]{6}$/i;
const VAR_NAMES = [
  "--background",
  "--primary",
  "--foreground",
  "--on-primary",
  "--accent-ink",
];

// Only accept well-formed saved values; anything else falls back to defaults.
export function cleanTheme(raw: unknown): ThemeChoice {
  if (!raw || typeof raw !== "object") return DEFAULT_THEME;
  const o = raw as Partial<ThemeChoice>;
  const c = (o.custom ?? {}) as Partial<CustomTheme>;
  return {
    mode: o.mode === "light" || o.mode === "custom" ? o.mode : "dark",
    custom: {
      bg: HEX.test(c.bg ?? "") ? (c.bg as string) : DEFAULT_CUSTOM.bg,
      accent: HEX.test(c.accent ?? "")
        ? (c.accent as string)
        : DEFAULT_CUSTOM.accent,
      text: HEX.test(c.text ?? "") ? (c.text as string) : DEFAULT_CUSTOM.text,
    },
  };
}

export function readTheme(): ThemeChoice {
  try {
    return cleanTheme(JSON.parse(localStorage.getItem(THEME_KEY) || "null"));
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(theme: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(theme));
  } catch {
    // Storage blocked (private mode): the theme still applies for this visit.
  }
}

// Relative luminance of a #rrggbb colour: 0 = black, 1 = white.
export function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Blend two #rrggbb colours (t = 0 keeps a, t = 1 gives b).
function mixHex(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const ch = [16, 8, 0].map((shift) => {
    const va = (pa >> shift) & 255,
      vb = (pb >> shift) & 255;
    return Math.round(va + (vb - va) * t);
  });
  return (
    "#" +
    ch.map((v) => v.toString(16).padStart(2, "0")).join("")
  );
}

// WCAG contrast ratio between two #rrggbb colours (1 .. 21).
export function contrast(a: string, b: string) {
  const la = luminance(a),
    lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Accent colour that stays readable as TEXT on the chosen background: the
// accent itself when it already has enough contrast, otherwise the closest
// blend of it toward white (on dark backgrounds) or black (on light ones)
// that reaches 4.5:1.
export function accentInk(accent: string, bg: string) {
  if (contrast(accent, bg) >= 4.5) return accent;
  const toward = luminance(bg) > 0.4 ? "#000000" : "#ffffff";
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(mixHex(accent, toward, mid), bg) >= 4.5) hi = mid;
    else lo = mid;
  }
  return mixHex(accent, toward, hi);
}

export function applyTheme(theme: ThemeChoice) {
  const el = document.documentElement;
  el.dataset.theme = theme.mode;
  let bg: string = FIXED_BG.dark;
  if (theme.mode === "custom") {
    const { bg: b, accent, text } = theme.custom;
    bg = b;
    el.style.setProperty("--background", b);
    el.style.setProperty("--primary", accent);
    el.style.setProperty("--foreground", text);
    // Text on top of the accent (buttons): dark ink on a bright accent,
    // white on a dark accent.
    el.style.setProperty(
      "--on-primary",
      luminance(accent) > 0.42 ? "#101216" : "#ffffff",
    );
    // Accent as text/icon colour, darkened or lightened enough to read on
    // the chosen background.
    el.style.setProperty("--accent-ink", accentInk(accent, b));
    el.style.colorScheme = luminance(b) > 0.5 ? "light" : "dark";
  } else {
    VAR_NAMES.forEach((name) => el.style.removeProperty(name));
    el.style.removeProperty("color-scheme");
    bg = FIXED_BG[theme.mode];
  }
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", bg);
}
