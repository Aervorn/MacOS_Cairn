import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp } from "lucide-react";

export type SortKey = "added" | "title" | "domain";
export type SortDir = "asc" | "desc";

const KEYS: SortKey[] = ["added", "title", "domain"];

/** Ordre d'affichage des liens : critère + sens. */
export function SortSwitch({ sortKey, dir, onKey, onDir }: { sortKey: SortKey; dir: SortDir; onKey: (key: SortKey) => void; onDir: (dir: SortDir) => void }) {
  const { t } = useTranslation();
  return (
    <div className="sort-switch">
      <select value={sortKey} aria-label={t("sort.label")} onChange={(e) => onKey(e.target.value as SortKey)}>
        {KEYS.map((k) => (
          <option key={k} value={k}>
            {t(`sort.${k}`)}
          </option>
        ))}
      </select>
      <button title={t(dir === "asc" ? "sort.asc" : "sort.desc")} onClick={() => onDir(dir === "asc" ? "desc" : "asc")}>
        {dir === "asc" ? <ArrowUp size={14} strokeWidth={1.75} /> : <ArrowDown size={14} strokeWidth={1.75} />}
      </button>
    </div>
  );
}
