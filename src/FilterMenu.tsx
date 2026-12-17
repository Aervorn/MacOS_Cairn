import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ListFilter } from "lucide-react";
import { activeCount, CONTENT_TYPES, NO_FILTERS, type DateFilter, type Filters, type Health, type Origin, type Tri } from "./filters";

const DATES: DateFilter[] = ["any", "today", "week", "month", "year"];

/** Menu « Filtres » : date d'ajout, type de contenu, lu / non lu, archivé / non archivé. S'ajoutent à la vue affichée. */
export function FilterMenu({ value, onChange }: { value: Filters; onChange: (next: Filters) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const count = activeCount(value);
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

  const tri = (key: "read" | "archived") => (
    <div className="segmented filter-segmented">
      {(["any", "yes", "no"] as Tri[]).map((v) => (
        <button key={v} className={value[key] === v ? "selected" : ""} onClick={() => onChange({ ...value, [key]: v })}>
          {t(`filters.${key}.${v}`)}
        </button>
      ))}
    </div>
  );

  return (
    <div className="display-menu" ref={root}>
      <button className={`display-button filter-button${open ? " on" : ""}${count > 0 ? " active" : ""}`} title={t("filters.title")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListFilter size={14} strokeWidth={1.75} />
        {count > 0 && <span className="filter-badge">{count}</span>}
      </button>
      {open && (
        <div className="display-panel filter-panel">
          <h3 className="label">{t("filters.date")}</h3>
          <select value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value as DateFilter })}>
            {DATES.map((d) => (
              <option key={d} value={d}>
                {t(`filters.dates.${d}`)}
              </option>
            ))}
          </select>
          <h3 className="label">{t("filters.type")}</h3>
          {CONTENT_TYPES.map((c) => (
            <label key={c} className="display-check">
              <input
                type="checkbox"
                checked={value.types.includes(c)}
                onChange={(e) => onChange({ ...value, types: e.target.checked ? [...value.types, c] : value.types.filter((x) => x !== c) })}
              />
              <span>{t(`filters.types.${c}`)}</span>
            </label>
          ))}
          <h3 className="label">{t("filters.originLabel")}</h3>
          <div className="segmented filter-segmented">
            {(["any", "web", "local"] as Origin[]).map((v) => (
              <button key={v} className={value.origin === v ? "selected" : ""} onClick={() => onChange({ ...value, origin: v })}>
                {t(`filters.origin.${v}`)}
              </button>
            ))}
          </div>
          <h3 className="label">{t("filters.healthLabel")}</h3>
          <div className="segmented filter-segmented">
            {(["any", "dead"] as Health[]).map((v) => (
              <button key={v} className={value.health === v ? "selected" : ""} onClick={() => onChange({ ...value, health: v })}>
                {t(`filters.health.${v}`)}
              </button>
            ))}
          </div>
          <h3 className="label">{t("filters.readLabel")}</h3>
          {tri("read")}
          <h3 className="label">{t("filters.archivedLabel")}</h3>
          {tri("archived")}
          <button className="button filter-reset" disabled={count === 0} onClick={() => onChange(NO_FILTERS)}>
            {t("filters.reset")}
          </button>
        </div>
      )}
    </div>
  );
}
