import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { applyAppearance, applyFont, savedAppearance, savedFont, type Appearance } from "./preferences";
import { checkForUpdates, updatesEnabled, useUpdater } from "./updater";
import { errorText, showToast } from "aervorn-ui";
import { ImportCard } from "./ImportCard";
import { ExportCard } from "./ExportCard";
import { CaptureCard } from "./CaptureCard";
import { BookmarkletCard } from "./BookmarkletCard";
import { ExtensionCard } from "./ExtensionCard";
import { LinkCheckCard } from "./LinkCheckCard";
import { getSetting, READER_WIDTHS, recheckVideoTool, resetData, setSetting, useVideoTool } from "./links";

type BackupFile = { name: string; size: number; modified: number };

/** Réglages : cartes rangées en colonnes explicites, de hauteurs proches (pas de rangées, qui laissent des trous). */
export function SettingsScreen({ version, onOpenSites }: { version: string; onOpenSites: () => void }) {
  const { t, i18n } = useTranslation();
  const [language, setLanguage] = useState<"system" | "fr" | "en">(() => {
    try {
      const v = localStorage.getItem("language");
      return v === "fr" || v === "en" ? v : "system";
    } catch {
      return "system";
    }
  });
  const [translate, setTranslate] = useState(false);
  const [readerWidth, setReaderWidth] = useState("full");
  const [autoArchive, setAutoArchive] = useState(true);
  const [unarchivedClick, setUnarchivedClick] = useState("reader");
  const [adblock, setAdblock] = useState(true);
  const [maxFile, setMaxFile] = useState("200");
  const [videoQuality, setVideoQuality] = useState("1080");
  const videoTool = useVideoTool();
  const missingTools = [videoTool.ytdlp ? "" : "yt-dlp", videoTool.ffmpeg ? "" : "ffmpeg"].filter(Boolean);
  const installCommand = missingTools.length ? `brew install ${missingTools.join(" ")}` : "";
  const [resetAsk, setResetAsk] = useState<"archives" | "links" | "all" | null>(null);
  const [backupFrequency, setBackupFrequency] = useState("off");
  const [backupKeep, setBackupKeep] = useState("7");
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [icloudMissing, setIcloudMissing] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  // Restauration : nom de la sauvegarde choisie dans la fenêtre (null : fenêtre fermée)
  const [restoreName, setRestoreName] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const loadBackups = () =>
    invoke<BackupFile[]>("list_backups").then(
      (list) => {
        setBackups(list);
        setIcloudMissing(false);
      },
      () => {
        setBackups([]);
        setIcloudMissing(true);
      },
    );
  const [appearance, setAppearance] = useState<Appearance>(savedAppearance);
  useEffect(() => {
    const sync = () => setAppearance(savedAppearance());
    window.addEventListener("appearance-changed", sync);
    return () => window.removeEventListener("appearance-changed", sync);
  }, []);
  const [font, setFont] = useState(savedFont);
  const [fonts, setFonts] = useState<string[]>([]);
  const updater = useUpdater();

  useEffect(() => {
    void getSetting("reader_width").then((v) => setReaderWidth(v && v in READER_WIDTHS ? v : "full"), () => undefined);
    void getSetting("backup_frequency").then((v) => setBackupFrequency(v === "daily" || v === "weekly" ? v : "off"), () => undefined);
    void getSetting("backup_keep").then((v) => setBackupKeep(v && /^\d+$/.test(v) ? v : "7"), () => undefined);
    void loadBackups();
    void getSetting("auto_archive").then((v) => setAutoArchive(v !== "0"), () => undefined);
    void getSetting("unarchived_click").then((v) => setUnarchivedClick(v === "browser" ? "browser" : "reader"), () => undefined);
    void getSetting("video_quality").then((v) => setVideoQuality(v && /^\d+$/.test(v) ? v : "1080"), () => undefined);
    void getSetting("max_file_mb").then((v) => setMaxFile(v && /^\d+$/.test(v) ? v : "200"), () => undefined);
    void getSetting("adblock").then((v) => setAdblock(v !== "0"), () => undefined);
    void getSetting("translate_to").then((v) => setTranslate(!!v), () => undefined);
  }, []);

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
            <div className="segmented" role="group" aria-label={t("settings.appearance")}>
              {(["system", "light", "dark"] as Appearance[]).map((v) => (
                <button
                  key={v}
                  className={appearance === v ? "selected" : ""}
                  aria-pressed={appearance === v}
                  onClick={() => {
                    setAppearance(v);
                    applyAppearance(v);
                  }}
                >
                  {t(`settings.${v}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="setting">
            <span>{t("settings.language")}</span>
            <div className="segmented" role="group" aria-label={t("settings.language")}>
              {(
                [
                  ["system", t("settings.system")],
                  ["fr", "Français"],
                  ["en", "English"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  className={language === v ? "selected" : ""}
                  aria-pressed={language === v}
                  onClick={() => {
                    setLanguage(v);
                    // « Système » : la langue de macOS ; sinon le choix est retenu
                    try {
                      if (v === "system") localStorage.removeItem("language");
                      else localStorage.setItem("language", v);
                    } catch {
                      /* stockage indisponible : le choix vaut pour cette session */
                    }
                    void i18n.changeLanguage(v === "system" ? (navigator.language.startsWith("fr") ? "fr" : "en") : v);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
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
        <section className="settings-card">
          <h2>{t("settings.reading")}</h2>
          <div className="setting">
            <span>{t("settings.readerWidth")}</span>
            <select
              value={readerWidth}
              onChange={(e) => {
                setReaderWidth(e.target.value);
                void setSetting("reader_width", e.target.value);
              }}
            >
              {Object.keys(READER_WIDTHS).map((k) => (
                <option key={k} value={k}>
                  {t(`settings.width_${k}`)}
                </option>
              ))}
            </select>
          </div>
        </section>
        <section className="settings-card">
          <h2>{t("settings.archiving")}</h2>
          <div className="setting">
            <div>
              <span>{t("settings.autoArchive")}</span>
              <div className="setting-hint">{t("settings.autoArchiveHint")}</div>
            </div>
            <select
              value={autoArchive ? "on" : "off"}
              onChange={(e) => {
                const on = e.target.value === "on";
                setAutoArchive(on);
                void setSetting("auto_archive", on ? "1" : "0");
              }}
            >
              <option value="on">{t("settings.autoArchiveOn")}</option>
              <option value="off">{t("settings.autoArchiveOff")}</option>
            </select>
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.unarchivedClick")}</span>
              <div className="setting-hint">{t("settings.unarchivedClickHint")}</div>
            </div>
            <select
              value={unarchivedClick}
              onChange={(e) => {
                setUnarchivedClick(e.target.value);
                void setSetting("unarchived_click", e.target.value);
              }}
            >
              <option value="reader">{t("settings.openReader")}</option>
              <option value="browser">{t("settings.openBrowser")}</option>
            </select>
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.maxFile")}</span>
              <div className="setting-hint">{t("settings.maxFileHint")}</div>
            </div>
            <select
              value={maxFile}
              onChange={(e) => {
                setMaxFile(e.target.value);
                void setSetting("max_file_mb", e.target.value);
              }}
            >
              {[50, 100, 200, 500, 1000].map((mb) => (
                <option key={mb} value={String(mb)}>
                  {mb >= 1000 ? "1 Go" : `${mb} Mo`}
                </option>
              ))}
            </select>
          </div>
          <div className="setting tool-setting">
            <div>
              <span>{t("settings.videoTools")}</span>
              <div className="setting-hint">{t("settings.videoToolsHint")}</div>
            </div>
            <button className="button" onClick={() => void recheckVideoTool()}>
              {t("settings.toolRecheck")}
            </button>
            <ul className="tool-box">
              {[
                { name: "yt-dlp", info: videoTool.ytdlp },
                { name: "ffmpeg", info: videoTool.ffmpeg },
              ].map((tool) => (
                <li key={tool.name}>
                  <div className="tool-name">
                    <strong>{tool.name}</strong>
                    {tool.info && <span className="setting-hint">{tool.info.path}</span>}
                  </div>
                  <span className={`tool-chip ${tool.info ? "ok" : "missing"}`}>
                    {tool.info ? t("settings.toolInstalled", { version: tool.info.version }) : t("settings.toolMissing")}
                  </span>
                </li>
              ))}
            </ul>
            {installCommand && (
              <div className="tool-install">
                <div className="setting-hint">{t("settings.toolInstall")}</div>
                <div className="tool-cmd">
                  <code>{installCommand}</code>
                  <button
                    className="button"
                    onClick={() => void navigator.clipboard.writeText(installCommand).then(() => showToast(t("settings.toolCopied")), () => undefined)}
                  >
                    {t("settings.toolCopy")}
                  </button>
                </div>
                <div className="setting-hint">{t("settings.toolBrew")}</div>
              </div>
            )}
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.videoQuality")}</span>
              <div className="setting-hint">{t("settings.videoQualityHint")}</div>
            </div>
            <select
              value={videoQuality}
              disabled={!videoTool.ytdlp}
              onChange={(e) => {
                setVideoQuality(e.target.value);
                void setSetting("video_quality", e.target.value);
              }}
            >
              <option value="480">480p</option>
              <option value="720">720p</option>
              <option value="1080">1080p</option>
              <option value="0">{t("settings.videoBest")}</option>
            </select>
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.adblock")}</span>
              <div className="setting-hint">{t("settings.adblockHint")}</div>
            </div>
            <select
              value={adblock ? "on" : "off"}
              onChange={(e) => {
                const on = e.target.value === "on";
                setAdblock(on);
                void setSetting("adblock", on ? "1" : "0");
              }}
            >
              <option value="on">{t("settings.autoArchiveOn")}</option>
              <option value="off">{t("settings.autoArchiveOff")}</option>
            </select>
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.pageLanguage")}</span>
              <div className="setting-hint">{t("settings.pageLanguageHint")}</div>
            </div>
            <select
              value={translate ? "translated" : "original"}
              onChange={(e) => {
                const on = e.target.value === "translated";
                setTranslate(on);
                // On enregistre la langue de l'app comme langue de traduction ; vide : version d'origine
                void setSetting("translate_to", on ? i18n.language : "");
              }}
            >
              <option value="original">{t("settings.pageOriginal")}</option>
              <option value="translated">{t("settings.pageTranslated")}</option>
            </select>
          </div>
          <div className="setting">
            <div>
              <span>{t("sites.title")}</span>
              <div className="setting-hint">{t("sites.settingsHint")}</div>
            </div>
            <button className="button" onClick={onOpenSites}>
              {t("nav.siteManager")}
            </button>
          </div>
        </section>
        <LinkCheckCard />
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
      <div className="settings-column">
        <CaptureCard />
        <ExtensionCard />
        <BookmarkletCard />
        <section className="settings-card">
          <h2>{t("settings.importExport")}</h2>
          <ImportCard />
          <ExportCard />
        </section>
        <section className="settings-card">
          <h2>{t("settings.backup")}</h2>
          <div className="setting">
            <div>
              <span>{t("settings.backupFrequency")}</span>
              <div className="setting-hint">{icloudMissing ? t("settings.backupNoIcloud") : t("settings.backupHint")}</div>
            </div>
            <select
              value={backupFrequency}
              onChange={(e) => {
                setBackupFrequency(e.target.value);
                void setSetting("backup_frequency", e.target.value);
              }}
            >
              <option value="off">{t("settings.backupOff")}</option>
              <option value="daily">{t("settings.backupDaily")}</option>
              <option value="weekly">{t("settings.backupWeekly")}</option>
            </select>
          </div>
          <div className="setting">
            <span>{t("settings.backupKeep")}</span>
            <select
              value={backupKeep}
              onChange={(e) => {
                setBackupKeep(e.target.value);
                void setSetting("backup_keep", e.target.value);
              }}
            >
              {[3, 5, 7, 10, 20, 30].map((n) => (
                <option key={n} value={String(n)}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="setting">
            <span>{backups[0] ? t("settings.backupLast", { date: new Date(backups[0].modified * 1000).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) }) : t("settings.backupNone")}</span>
            <button
              className="button"
              disabled={backingUp || icloudMissing}
              onClick={() => {
                setBackingUp(true);
                invoke("backup_now")
                  .then(() => showToast(t("settings.backupDone")))
                  .catch(() => showToast(t("settings.backupFailed")))
                  .finally(() => {
                    setBackingUp(false);
                    void loadBackups();
                  });
              }}
            >
              {t("settings.backupNow")}
            </button>
            <button className="button" disabled={icloudMissing || backups.length === 0} onClick={() => setRestoreName(backups[0]?.name ?? null)}>
              {t("settings.backupRestore")}
            </button>
            <button className="button" disabled={icloudMissing} onClick={() => void invoke("reveal_backups")}>
              {t("settings.backupReveal")}
            </button>
          </div>
        </section>
        <section className="settings-card danger-zone">
          <h2>{t("settings.danger")}</h2>
          <div className="setting">
            <div>
              <span>{t("settings.resetArchives")}</span>
              <div className="setting-hint">{t("settings.resetArchivesHint")}</div>
            </div>
            <button className="button danger" onClick={() => setResetAsk("archives")}>
              {t("settings.resetArchivesButton")}
            </button>
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.resetLinks")}</span>
              <div className="setting-hint">{t("settings.resetLinksHint")}</div>
            </div>
            <button className="button danger" onClick={() => setResetAsk("links")}>
              {t("settings.resetLinksButton")}
            </button>
          </div>
          <div className="setting">
            <div>
              <span>{t("settings.resetAll")}</span>
              <div className="setting-hint">{t("settings.resetAllHint")}</div>
            </div>
            <button className="button danger" onClick={() => setResetAsk("all")}>
              {t("settings.resetAllButton")}
            </button>
          </div>
        </section>
      </div>
      {restoreName !== null && (
        <div className="backdrop" onClick={() => !restoring && setRestoreName(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("settings.restoreTitle")}</h3>
            <p>{t("settings.restoreText")}</p>
            <label className="field">
              <span>{t("settings.restoreChoose")}</span>
              <select className="text-input" value={restoreName} disabled={restoring} onChange={(e) => setRestoreName(e.target.value)}>
                {backups.map((b) => (
                  <option key={b.name} value={b.name}>
                    {new Date(b.modified * 1000).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })} · {(b.size / 1_048_576).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} {i18n.language.startsWith("fr") ? "Mo" : "MB"}
                  </option>
                ))}
              </select>
            </label>
            <div className="dialog-actions">
              <button className="button" disabled={restoring} onClick={() => setRestoreName(null)}>
                {t("links.cancel")}
              </button>
              <button
                className="button danger"
                disabled={restoring}
                onClick={() => {
                  setRestoring(true);
                  // En cas de réussite, Cairn redémarre
                  invoke("restore_backup", { name: restoreName })
                    .catch((e) => {
                      const code = errorText(e);
                      showToast(code === "invalid_backup" ? t("settings.restoreInvalid") : code === "safety_backup" ? t("settings.restoreSafetyFailed") : code);
                      setRestoreName(null);
                      void loadBackups();
                    })
                    .finally(() => setRestoring(false));
                }}
              >
                {t("settings.restoreConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
      {resetAsk && (
        <div className="backdrop" onClick={() => setResetAsk(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t(`settings.reset${resetAsk === "all" ? "All" : resetAsk === "links" ? "Links" : "Archives"}Title`)}</h3>
            <p>{t(`settings.reset${resetAsk === "all" ? "All" : resetAsk === "links" ? "Links" : "Archives"}Text`)}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setResetAsk(null)}>
                {t("links.cancel")}
              </button>
              <button
                className="button danger"
                onClick={() => {
                  const scope = resetAsk;
                  setResetAsk(null);
                  void resetData(scope).then(() => showToast(t("settings.resetDone")));
                }}
              >
                {t("settings.resetConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
