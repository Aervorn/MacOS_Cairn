import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Copy } from "lucide-react";
import { showToast } from "aervorn-ui";

/** Code du favori : envoie l'adresse de la page affichée à Cairn */
const CODE = "javascript:void(location.href='cairn://add?url='+encodeURIComponent(location.href))";

/** Carte « Bouton pour le navigateur » : un favori à glisser dans la barre de favoris */
export function BookmarkletCard() {
  const { t } = useTranslation();
  const link = useRef<HTMLAnchorElement>(null);

  // React bloque les adresses « javascript: » dans le rendu : on la pose directement
  useEffect(() => {
    link.current?.setAttribute("href", CODE);
  }, []);

  return (
    <section className="settings-card">
      <h2>{t("bookmarklet.title")}</h2>
      <p className="card-text">{t("bookmarklet.intro")}</p>
      <div className="setting">
        <div>
          <span>{t("bookmarklet.drag")}</span>
          <div className="setting-hint">{t("bookmarklet.dragHint")}</div>
        </div>
        <a
          ref={link}
          className="bookmarklet"
          title={t("bookmarklet.dragTip")}
          draggable
          // Un clic ici ne doit rien faire : le code est fait pour la page du navigateur
          onClick={(e) => e.preventDefault()}
        >
          + Cairn
        </a>
      </div>
      <div className="setting">
        <div>
          <span>{t("bookmarklet.manual")}</span>
          <div className="setting-hint">{t("bookmarklet.manualHint")}</div>
        </div>
        <button
          className="button"
          onClick={() => void navigator.clipboard.writeText(CODE).then(() => showToast(t("bookmarklet.copied")), () => undefined)}
        >
          <Copy size={14} strokeWidth={1.75} />
          {t("bookmarklet.copy")}
        </button>
      </div>
      <p className="card-text foot">{t("bookmarklet.firstTime")}</p>
    </section>
  );
}
