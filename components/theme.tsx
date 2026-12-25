"use client";
import { useEffect, useState } from "react";
import { Check, Moon, Palette, RotateCcw, Sun } from "lucide-react";
import {
  DEFAULT_CUSTOM,
  DEFAULT_THEME,
  applyTheme,
  readTheme,
  saveTheme,
  type ThemeChoice,
  type ThemeMode,
} from "@/lib/theme";

const MODES: { id: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { id: "dark", label: "Dark", Icon: Moon },
  { id: "light", label: "Light", Icon: Sun },
  { id: "custom", label: "Custom", Icon: Palette },
];
const COLORS = [
  ["bg", "Background"],
  ["accent", "Accent"],
  ["text", "Text"],
] as const;

// Theme chooser shown in the menu (three-line button) and in the desktop
// header popover. Picking an option applies it and remembers it.
export default function ThemePicker() {
  const [theme, setTheme] = useState<ThemeChoice>(DEFAULT_THEME);

  useEffect(() => {
    const saved = readTheme();
    setTheme(saved);
    applyTheme(saved);
  }, []);

  function pick(next: ThemeChoice) {
    setTheme(next);
    saveTheme(next);
    applyTheme(next);
  }

  return (
    <div className="themePick">
      <p className="themeHead">Theme</p>
      <div className="themeModes" role="radiogroup" aria-label="Theme">
        {MODES.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={theme.mode === id}
            aria-pressed={theme.mode === id}
            className={theme.mode === id ? "active" : undefined}
            onClick={() => pick({ ...theme, mode: id })}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      {theme.mode === "custom" && (
        <div className="themeColors">
          {COLORS.map(([key, label]) => (
            <label key={key}>
              <span>{label}</span>
              <input
                type="color"
                aria-label={`${label} colour`}
                value={theme.custom[key]}
                onChange={(e) =>
                  pick({
                    ...theme,
                    custom: { ...theme.custom, [key]: e.target.value },
                  })
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="chip themeReset"
            onClick={() =>
              pick({
                ...theme,
                custom: { ...DEFAULT_CUSTOM },
              })
            }
          >
            <RotateCcw size={15} /> Reset colours
          </button>
          <p className="themeNote">
            <Check size={14} /> Saved on this device automatically.
          </p>
        </div>
      )}
    </div>
  );
}
