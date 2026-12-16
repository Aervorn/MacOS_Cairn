import { useTranslation } from "react-i18next";
import { UpdateNotes } from "aervorn-ui";
import { installUpdate, useUpdater } from "./updater";

export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { version, notes, status } = useUpdater();
  const installing = status === "installing";
  return (
    <div className="backdrop" onKeyDown={(e) => e.key === "Escape" && !installing && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true">
        <h3>{t("update.title")}</h3>
        <p className="muted">{t("update.message", { name: t("app.name"), version })}</p>
        <UpdateNotes notes={notes} lang={i18n.language} title={t("update.notes")} />
        <div className="dialog-actions">
          <button className="button" autoFocus disabled={installing} onClick={onClose}>
            {t("update.later")}
          </button>
          <button className="button primary" disabled={installing} onClick={() => void installUpdate()}>
            {t("update.install")}
          </button>
        </div>
      </div>
    </div>
  );
}
