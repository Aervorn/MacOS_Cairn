import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import type { ViewMode } from "./links";

export interface DisplayOptions {
  illustration: boolean;
  note: boolean;
  tags: boolean;
  info: boolean;
  /** Taille des illustrations, en % (60–160) */
  size: number;
}

export const DEFAULT_DISPLAY: DisplayOptions = { illustration: true, note: true, tags: true, info: true, size: 100 };

export function parseDisplay(raw: string | null): DisplayOptions {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<DisplayOptions>;
    return {
      illustration: v.illustration !== false,
      note: v.note !== false,
      tags: v.tags !== false,
      info: v.info !== false,
      size: typeof v.size === "number" ? Math.min(160, Math.max(60, v.size)) : 100,
    };
  } catch {
    return DEFAULT_DISPLAY;
  }
}

const TOGGLES = ["illustration", "note", "tags", "info"] as const;

/** Options qui ont un effet dans chaque mode d'affichage */
const APPLIES: Record<ViewMode, readonly (typeof TOGGLES)[number][]> = {
  list: ["illustration", "note", "tags", "info"],
  cards: ["illustration", "note", "tags", "info"],
  mosaic: ["tags", "info"],
  titles: ["tags", "info"],
};
const HAS_SIZE: Record<ViewMode, boolean> = { list: true, cards: true, mosaic: true, titles: false };

/** Menu « Afficher » : choisit les éléments visibles sur chaque lien et la taille des illustrations. */
export function DisplayMenu({ mode, value, onChange }: { mode: ViewMode; value: DisplayOptions; onChange: (next: DisplayOptions) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="display-menu" ref={root}>
      <button className={`display-button${open ? " on" : ""}`} title={t("displayMenu.title")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={14} strokeWidth={1.75} />
      </button>
      {open && (
        <div className="display-panel">
          <h3 className="label">{t("displayMenu.show")}</h3>
          {TOGGLES.filter((k) => APPLIES[mode].includes(k)).map((k) => (
            <label key={k} className="display-check">
              <input type="checkbox" checked={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
              <span>{t(`displayMenu.${k}`)}</span>
            </label>
          ))}
          {HAS_SIZE[mode] && (
            <>
              <h3 className="label">{t("displayMenu.size")}</h3>
              <input
                className="display-slider"
                type="range"
                min={60}
                max={160}
                step={10}
                value={value.size}
                disabled={!value.illustration && mode !== "mosaic"}
                onChange={(e) => onChange({ ...value, size: Number(e.target.value) })}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
