import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { FolderOpen } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";

type BridgeInfo = { listening: boolean; port: number; folder: string };

/** Carte « Extension de navigateur » : état du serveur local et installation de l'extension (Chrome, Opera, Vivaldi…) */
export function ExtensionCard() {
  const { t } = useTranslation();
  const [info, setInfo] = useState<BridgeInfo | null>(null);

  useEffect(() => {
    invoke<BridgeInfo>("bridge_info").then(setInfo, () => setInfo(null));
  }, []);

  return (
    <section className="settings-card">
      <h2>{t("extension.title")}</h2>
      <p className="card-text">{t("extension.intro")}</p>
      <div className="setting">
        <div>
          <span>{t("extension.status")}</span>
          <div className="setting-hint">{t("extension.statusHint")}</div>
        </div>
        {info && (
          <span className={`tool-chip ${info.listening ? "ok" : "missing"}`}>
            {info.listening ? t("extension.listening", { port: info.port }) : t("extension.notListening")}
          </span>
        )}
      </div>
      <div className="setting">
        <div>
          <span>{t("extension.install")}</span>
          <ol className="extension-steps setting-hint">
            <li>{t("extension.step1")}</li>
            <li>{t("extension.step2")}</li>
            <li>{t("extension.step3")}</li>
          </ol>
        </div>
        <button className="button" onClick={() => void invoke("reveal_extension").catch((e) => showToast(errorText(e)))}>
          <FolderOpen size={14} strokeWidth={1.75} />
          {t("extension.reveal")}
        </button>
      </div>
      <p className="card-text foot">{t("extension.shortcut")}</p>
    </section>
  );
}
