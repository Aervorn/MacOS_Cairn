import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getSetting, setSetting } from "./links";

/** Carte en haut de la corbeille : vidage automatique et bouton « Vider la corbeille ». */
export function TrashCard({ count, onEmpty }: { count: number; onEmpty: () => void }) {
  const { t } = useTranslation();
  const [days, setDays] = useState("0");
  useEffect(() => {
    void getSetting("trash_days").then((v) => setDays(v && /^\d+$/.test(v) ? v : "0"), () => undefined);
  }, []);

  return (
    <section className="settings-card trash-card">
      <div className="setting">
        <div>
          <span>{t("settings.trashDays")}</span>
          <div className="setting-hint">{t("settings.trashDaysHint")}</div>
        </div>
        <select
          value={days}
          onChange={(e) => {
            setDays(e.target.value);
            void setSetting("trash_days", e.target.value);
          }}
        >
          <option value="0">{t("settings.trashNever")}</option>
          {[7, 30, 90].map((d) => (
            <option key={d} value={String(d)}>
              {t("settings.trashAfter", { count: d })}
            </option>
          ))}
        </select>
        <button className="button danger" disabled={count === 0} onClick={onEmpty}>
          {t("trash.empty")}
        </button>
      </div>
    </section>
  );
}
