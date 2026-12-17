import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { errorText, showToast } from "aervorn-ui";
import { checkInfo, checkLinks, getSetting, setSetting, type CheckInfo } from "./links";

/** Carte « Liens morts » des réglages : vérification à la demande et vérification automatique hebdomadaire */
export function LinkCheckCard() {
  const { t, i18n } = useTranslation();
  const [info, setInfo] = useState<CheckInfo>({ running: false, last: null, dead: 0 });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [auto, setAuto] = useState(true);

  const refresh = useCallback(() => void checkInfo().then(setInfo, () => undefined), []);

  useEffect(() => {
    refresh();
    void getSetting("link_check_auto").then((v) => setAuto(v !== "0"), () => undefined);
    // La vérification peut aussi avoir été lancée automatiquement : on suit sa progression
    const un = listen<{ done: number; total: number }>("check-progress", (e) => {
      setProgress(e.payload.done < e.payload.total ? e.payload : null);
      if (e.payload.done >= e.payload.total) refresh();
    });
    const changed = listen("links-changed", refresh);
    return () => {
      void un.then((f) => f());
      void changed.then((f) => f());
    };
  }, [refresh]);

  const run = async () => {
    setInfo((i) => ({ ...i, running: true }));
    setProgress({ done: 0, total: 0 });
    try {
      const r = await checkLinks();
      showToast(r.newDead > 0 ? t("dead.doneNew", { count: r.newDead }) : t("dead.done", { count: r.checked }));
    } catch (e) {
      const code = errorText(e);
      showToast(code === "offline" ? t("dead.offline") : code === "running" ? t("dead.running") : code);
    }
    setProgress(null);
    refresh();
  };

  const last = info.last
    ? new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(info.last * 1000))
    : null;
  const running = info.running || progress !== null;

  return (
    <section className="settings-card">
      <h2>{t("dead.title")}</h2>
      <div className="setting">
        <div>
          <span>{t("dead.check")}</span>
          <div className="setting-hint">{last ? t("dead.last", { date: last }) : t("dead.never")}</div>
          {running && (
            <div className="check-progress">
              <div className="progress" role="progressbar" aria-busy="true">
                <span />
              </div>
              {progress && progress.total > 0 && <span className="setting-hint">{t("dead.progress", { done: progress.done, total: progress.total })}</span>}
            </div>
          )}
        </div>
        <button className="button" disabled={running} onClick={() => void run()}>
          {running ? t("dead.checking") : t("dead.checkNow")}
        </button>
      </div>
      <div className="setting">
        <div>
          <span>{t("dead.auto")}</span>
          <div className="setting-hint">{t("dead.autoHint")}</div>
        </div>
        <select
          value={auto ? "on" : "off"}
          onChange={(e) => {
            const on = e.target.value === "on";
            setAuto(on);
            void setSetting("link_check_auto", on ? "1" : "0");
          }}
        >
          <option value="on">{t("dead.autoOn")}</option>
          <option value="off">{t("dead.autoOff")}</option>
        </select>
      </div>
      {info.dead > 0 && (
        <div className="setting">
          <span>{t("dead.count", { count: info.dead })}</span>
          <button className="button" onClick={() => window.dispatchEvent(new Event("show-dead-links"))}>
            {t("dead.show")}
          </button>
        </div>
      )}
    </section>
  );
}
