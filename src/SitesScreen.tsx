import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { KeyRound, LogIn, LogOut, Plus, Trash2 } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";

type LoginSite = { domain: string; store: string; connected: boolean };

/** Sites connectés : se connecter une fois à un site pour archiver ses pages réservées aux membres (Reddit…). */
export function SitesScreen() {
  const { t } = useTranslation();
  const [sites, setSites] = useState<LoginSite[]>([]);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [toRemove, setToRemove] = useState<LoginSite | null>(null);

  const load = () => invoke<LoginSite[]>("list_login_sites").then(setSites, () => setSites([]));
  useEffect(() => {
    void load();
    // La fenêtre de connexion d'un site vient d'être fermée
    const off = listen("sites-changed", () => void load());
    return () => void off.then((f) => f());
  }, []);

  const openLogin = (domain: string) =>
    invoke<string>("site_login", { domain, title: t("sites.windowTitle", { site: domain.trim() }) }).then(() => load());

  const action = (command: "site_logout" | "site_remove", domain: string) =>
    void invoke(command, { domain })
      .catch((e) => showToast(errorText(e)))
      .finally(() => void load());

  return (
    <div className="tag-manager">
      <div className="tag-manager-head">
        <p className="setting-hint">{t("sites.hint")}</p>
        <button
          className="button primary"
          onClick={() => {
            setError("");
            setDraft("");
          }}
        >
          <Plus size={14} strokeWidth={1.75} />
          {t("sites.add")}
        </button>
      </div>

      {sites.length === 0 ? (
        <div className="empty">
          <KeyRound size={28} strokeWidth={1.5} />
          <strong>{t("sites.empty")}</strong>
          <span>{t("sites.emptyHint")}</span>
        </div>
      ) : (
        <ul className="site-list">
          {sites.map((site) => (
            <li key={site.domain} className="site-card">
              <div className="site-text">
                <span className="site-domain">{site.domain}</span>
                <span className={`site-state${site.connected ? " on" : ""}`}>{site.connected ? t("sites.connected") : t("sites.disconnected")}</span>
              </div>
              <div className="tag-actions">
                {site.connected ? (
                  <button className="icon-button" title={t("sites.logout")} onClick={() => action("site_logout", site.domain)}>
                    <LogOut size={14} strokeWidth={1.75} />
                  </button>
                ) : (
                  <button className="icon-button" title={t("sites.login")} onClick={() => void openLogin(site.domain).catch((e) => showToast(errorText(e)))}>
                    <LogIn size={14} strokeWidth={1.75} />
                  </button>
                )}
                <button className="icon-button" title={t("sites.remove")} onClick={() => setToRemove(site)}>
                  <Trash2 size={14} strokeWidth={1.75} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft !== null && (
        <div className="backdrop" onClick={() => setDraft(null)}>
          <form
            className="dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              openLogin(draft)
                .then(() => setDraft(null))
                .catch((err) => setError(errorText(err) === "invalid_site" ? t("sites.invalid") : errorText(err)));
            }}
          >
            <h3>{t("sites.addTitle")}</h3>
            <p>{t("sites.addText")}</p>
            <label className="field">
              <span>{t("sites.field")}</span>
              <input className="text-input" autoFocus placeholder="reddit.com" value={draft} onChange={(e) => setDraft(e.target.value)} />
            </label>
            {error && <p className="error-text">{error}</p>}
            <div className="dialog-actions">
              <button className="button" type="button" onClick={() => setDraft(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" type="submit" disabled={!draft.trim()}>
                {t("sites.login")}
              </button>
            </div>
          </form>
        </div>
      )}

      {toRemove && (
        <div className="backdrop" onClick={() => setToRemove(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("sites.removeTitle")}</h3>
            <p>{t("sites.removeText", { site: toRemove.domain })}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setToRemove(null)}>
                {t("links.cancel")}
              </button>
              <button
                className="button danger"
                onClick={() => {
                  const site = toRemove;
                  setToRemove(null);
                  action("site_remove", site.domain);
                }}
              >
                {t("sites.remove")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
