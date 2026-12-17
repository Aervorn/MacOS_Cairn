import { Code2, LaptopMinimalCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { openUrl } from "./links";
import icon from "../src-tauri/icons/128x128@2x.png";

const REPOSITORY = "https://github.com/Aervorn/MacOS_Cairn";

/** Fenêtre « À propos de Cairn », ouverte par le menu de l'app (même modèle que Navloom, Flux et Nuvora). */
export function AboutDialog({ version, onClose }: { version: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      className="backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      tabIndex={-1}
      ref={(el) => el?.focus()}
    >
      <div className="dialog about-dialog" role="dialog" aria-modal="true" aria-label={t("about.title")}>
        <img className="about-icon" src={icon} alt="" draggable={false} />
        <h2>Cairn</h2>
        <p className="about-version">{t("settings.version", { version })}</p>
        <p className="about-pitch">{t("about.pitch")}</p>
        <div className="about-local">
          <strong>
            <LaptopMinimalCheck size={14} /> {t("about.localTitle")}
          </strong>
          <span>{t("about.localText")}</span>
        </div>
        <div className="about-credits">
          <span>{t("about.credits")}</span>
          <span>{t("about.stack")}</span>
        </div>
        <button className="about-link" onClick={() => void openUrl(REPOSITORY).catch(() => undefined)}>
          <Code2 size={13} /> {t("about.source")}
        </button>
      </div>
    </div>
  );
}
