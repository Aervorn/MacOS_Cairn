import { useTranslation } from "react-i18next";
import { AlignJustify, Columns3, LayoutGrid, List } from "lucide-react";
import type { ViewMode } from "./links";

const MODES: { mode: ViewMode; icon: typeof List }[] = [
  { mode: "list", icon: List },
  { mode: "cards", icon: LayoutGrid },
  { mode: "mosaic", icon: Columns3 },
  { mode: "titles", icon: AlignJustify },
];

/** Choix de la manière d'afficher les liens : liste, cartes, mosaïque ou titres. */
export function ModeSwitch({ mode, onChange }: { mode: ViewMode; onChange: (mode: ViewMode) => void }) {
  const { t } = useTranslation();
  return (
    <div className="mode-switch" role="radiogroup" aria-label={t("display.label")}>
      {MODES.map(({ mode: m, icon: Icon }) => (
        <button
          key={m}
          role="radio"
          aria-checked={mode === m}
          className={mode === m ? "on" : ""}
          title={t(`display.${m}`)}
          onClick={() => onChange(m)}
        >
          <Icon size={14} strokeWidth={1.75} />
        </button>
      ))}
    </div>
  );
}
