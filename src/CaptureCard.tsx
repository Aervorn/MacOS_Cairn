import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { showToast } from "aervorn-ui";
import { getSetting } from "./links";

const DEFAULT = "Command+Shift+KeyL";

/** « Command+Shift+KeyL » → « ⇧⌘L » */
function pretty(accelerator: string): string {
  const parts = accelerator.split("+");
  const key = parts[parts.length - 1].replace(/^Key|^Digit/, "");
  const mods = parts.slice(0, -1);
  const symbols: [string, string][] = [["Control", "⌃"], ["Alt", "⌥"], ["Shift", "⇧"], ["Command", "⌘"]];
  return symbols.filter(([name]) => mods.includes(name)).map(([, s]) => s).join("") + key;
}

/** Carte « Capture rapide » des réglages : raccourci global qui enregistre l'adresse du presse-papiers. */
export function CaptureCard() {
  const { t } = useTranslation();
  const [shortcut, setShortcut] = useState(DEFAULT);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    void getSetting("capture_shortcut").then((v) => setShortcut(v === null || v === undefined ? DEFAULT : v), () => undefined);
  }, []);

  const apply = async (accelerator: string) => {
    try {
      await invoke("set_capture_shortcut", { accelerator });
      setShortcut(accelerator);
    } catch {
      showToast(t("capture.failed"));
    }
  };

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(false);
      if (["Meta", "Control", "Alt", "Shift"].includes(e.key)) return;
      const mods = [e.metaKey && "Command", e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean) as string[];
      if (!mods.some((m) => m !== "Shift")) return showToast(t("capture.needModifier"));
      setRecording(false);
      void apply([...mods, e.code].join("+"));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording]);

  return (
    <section className="settings-card">
      <h2>{t("capture.title")}</h2>
      <div className="setting">
        <div>
          <span>{t("capture.label")}</span>
          <div className="setting-hint">{t("capture.hint")}</div>
        </div>
        <button className="button" onClick={() => setRecording(!recording)}>
          {recording ? t("capture.recording") : shortcut ? pretty(shortcut) : t("capture.none")}
        </button>
        {shortcut && !recording && (
          <button className="button" onClick={() => void apply("")}>
            {t("capture.disable")}
          </button>
        )}
      </div>
    </section>
  );
}
