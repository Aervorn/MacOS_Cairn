import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { applyAppearance, applyFont, savedAppearance, savedFont, type Appearance } from "./preferences";
import { checkForUpdates, updatesEnabled, useUpdater } from "./updater";

/** Réglages : cartes rangées en colonnes explicites, de hauteurs proches (pas de rangées, qui laissent des trous). */
export function SettingsScreen({ version }: { version: string }) {
  const { t } = useTranslation();
  const [appearance, setAppearance] = useState<Appearance>(savedAppearance);
  const [font, setFont] = useState(savedFont);
  const [fonts, setFonts] = useState<string[]>([]);
  const updater = useUpdater();

  useEffect(() => {
    invoke<string[]>("font_families").then(setFonts, () => setFonts([]));
  }, []);

  return (
    <div className="settings-columns">
      <div className="settings-column">
        <section className="settings-card">
          <h2>{t("settings.general")}</h2>
          <div className="setting">
            <span>{t("settings.appearance")}</span>
            <select
              value={appearance}
              onChange={(e) => {
                setAppearance(e.target.value as Appearance);
                applyAppearance(e.target.value as Appearance);
              }}
            >
              <option value="system">{t("settings.system")}</option>
              <option value="light">{t("settings.light")}</option>
              <option value="dark">{t("settings.dark")}</option>
            </select>
          </div>
          <div className="setting">
            <span>{t("settings.uiFont")}</span>
            <select
              value={font}
              onChange={(e) => {
                setFont(e.target.value);
                applyFont(e.target.value);
              }}
            >
              <option value="">{t("settings.uiFontSystem")}</option>
              {(font && !fonts.includes(font) ? [font, ...fonts] : fonts).map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <div className="setting font-sample">
            <span className="font-preview">{t("settings.uiFontSample")}</span>
          </div>
        </section>
      </div>
      <div className="settings-column">
        <section className="settings-card">
          <h2>{t("settings.updates")}</h2>
          <div className="setting">
            <span>{t("settings.version", { version })}</span>
            <button className="button" disabled={!updatesEnabled || updater.status === "checking"} onClick={() => void checkForUpdates()}>
              {t("settings.check")}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
