import { useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { showToast } from "aervorn-ui";
import { buildExport, type ExportFormat } from "./exportLinks";

/** Carte « Export » des réglages : tous les liens dans un fichier lisible par Raindrop, les navigateurs, etc. */
export function ExportCard() {
  const { t } = useTranslation();
  const [format, setFormat] = useState<ExportFormat>("html");
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const day = new Date().toISOString().slice(0, 10);
      const path = await save({ defaultPath: `cairn-${day}.${format}`, filters: [{ name: format.toUpperCase(), extensions: [format] }] });
      if (!path) return;
      const { text, count } = await buildExport(format);
      await invoke("save_text_file", { path, contents: text });
      showToast(t("exportAll.done", { count }));
    } catch {
      showToast(t("exportAll.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-card">
      <h2>{t("exportAll.title")}</h2>
      <div className="setting">
        <div>
          <span>{t("exportAll.label")}</span>
          <div className="setting-hint">{t("exportAll.hint")}</div>
        </div>
        <select value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
          <option value="html">{t("exportAll.html")}</option>
          <option value="csv">{t("exportAll.csv")}</option>
        </select>
        <button className="button" disabled={busy} onClick={() => void run()}>
          {t("exportAll.run")}
        </button>
      </div>
    </section>
  );
}
