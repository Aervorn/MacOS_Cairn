import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { Home, RefreshCw, Settings as SettingsIcon } from "lucide-react";
import { Keys, Toaster } from "aervorn-ui";
import { checkForUpdates, updatesEnabled, useUpdater } from "./updater";
import { SettingsScreen } from "./SettingsScreen";
import { UpdateDialog } from "./UpdateDialog";

type Screen = "home" | "settings";

export default function App() {
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>("home");
  const [version, setVersion] = useState("");
  const [dialog, setDialog] = useState(false);
  const updater = useUpdater();

  useEffect(() => {
    void getVersion().then(setVersion);
    // Au lancement : seule la ligne de la barre latérale change, aucune fenêtre
    const timer = setTimeout(() => void checkForUpdates(true), 4000);
    return () => clearTimeout(timer);
  }, []);

  // ⌘, ouvre les réglages
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === ",") setScreen((s) => (s === "settings" ? "home" : "settings"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const available = updater.status === "available";
  const updateLabel = available
    ? t("update.row", { version: updater.version })
    : !updatesEnabled
      ? t("nav.version")
      : updater.status === "upToDate"
        ? t("update.upToDate", { name: t("app.name") })
        : t("update.rest");

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="titlebar-space" />
        <nav className="sidebar-list">
          <h2 className="label">{t("nav.home")}</h2>
          <button className={`nav${screen === "home" ? " selected" : ""}`} onClick={() => setScreen("home")}>
            <Home size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.home")}</span>
          </button>
        </nav>
        <div className="sidebar-footer">
          <button className={`nav footer${screen === "settings" ? " selected" : ""}`} onClick={() => setScreen("settings")}>
            <SettingsIcon size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.settings")}</span>
            <Keys combo="⌘," />
          </button>
          <button
            className={`nav footer${available ? " update" : ""}`}
            disabled={!updatesEnabled}
            onClick={() => (available ? setDialog(true) : void checkForUpdates())}
          >
            {available ? <i className="update-dot" /> : <RefreshCw size={15} strokeWidth={1.75} />}
            <span className="nav-label">{updateLabel}</span>
            {!available && version && <span className="count">{version}</span>}
          </button>
          {/* La carte du bas est cliquable : elle montre les données de l'app dans le Finder */}
          <button className="app-card" title={t("nav.reveal")} onClick={() => void invoke("reveal_data_folder")}>
            <span className="monogram">{t("app.name").slice(0, 2)}</span>
            <span>
              <strong>{t("app.name")}</strong>
              <div className="muted">{t("app.pitch")}</div>
            </span>
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="header">
          <h1>{screen === "settings" ? t("settings.title") : t("nav.home")}</h1>
        </header>
        <div className="content">{screen === "settings" ? <SettingsScreen version={version} /> : null}</div>
      </main>
      {dialog && available && <UpdateDialog onClose={() => setDialog(false)} />}
      <Toaster />
    </div>
  );
}
