import { useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { showToast } from "aervorn-ui";
import { parseImport, type ImportItem } from "./importers";

type Preview = { file: string; items: ImportItem[] };

/** Carte « Import » des réglages : choisit un fichier (Raindrop, navigateur…), montre ce qu'il contient, puis importe. */
export function ImportCard() {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [archive, setArchive] = useState(true);
  const [busy, setBusy] = useState(false);

  const choose = async () => {
    const path = await open({ multiple: false, filters: [{ name: t("import.files"), extensions: ["html", "htm", "csv"] }] });
    if (typeof path !== "string") return;
    try {
      const content = await invoke<string>("read_text_file", { path });
      const items = parseImport(path, content);
      if (items.length === 0) showToast(t("import.empty"));
      else setPreview({ file: path.split("/").pop() ?? path, items });
    } catch {
      showToast(t("import.readFailed"));
    }
  };

  const run = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await invoke<{ added: number; duplicates: number; invalid: number }>("import_links", { items: preview.items, archive });
      showToast(t("import.done", { count: r.added, duplicates: r.duplicates }));
      setPreview(null);
    } catch {
      showToast(t("import.failed"));
    } finally {
      setBusy(false);
    }
  };

  const folders = preview ? new Set(preview.items.filter((i) => i.folder.length > 0).map((i) => i.folder.join("\u001f"))).size : 0;

  return (
    <section className="settings-card">
      <h2>{t("import.title")}</h2>
      <div className="setting">
        <div>
          <span>{t("import.import")}</span>
          <div className="setting-hint">{t("import.hint")}</div>
        </div>
        <button className="button" onClick={() => void choose()}>
          {t("import.choose")}
        </button>
      </div>
      {preview && (
        <div className="backdrop" onClick={() => !busy && setPreview(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("import.confirmTitle")}</h3>
            <p>{t("import.found", { count: preview.items.length, file: preview.file })}</p>
            <p className="setting-hint">{t("import.folders", { count: folders })}</p>
            <label className="display-check">
              <input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} />
              <span>{t("import.archive")}</span>
            </label>
            <div className="dialog-actions">
              <button className="button" disabled={busy} onClick={() => setPreview(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" disabled={busy} onClick={() => void run()}>
                {t("import.run")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
