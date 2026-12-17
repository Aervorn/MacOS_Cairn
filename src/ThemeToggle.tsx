import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Moon, Sun } from "lucide-react";
import { applyAppearance, effectiveDark } from "./preferences";

/** Bouton clair / sombre de la barre du haut : bascule d'un clic sur l'autre apparence. */
export function ThemeToggle() {
  const { t } = useTranslation();
  const [dark, setDark] = useState(effectiveDark);
  useEffect(() => {
    const sync = () => setDark(effectiveDark());
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    window.addEventListener("appearance-changed", sync);
    media.addEventListener("change", sync);
    return () => {
      window.removeEventListener("appearance-changed", sync);
      media.removeEventListener("change", sync);
    };
  }, []);
  return (
    <button
      className="header-icon"
      title={dark ? t("settings.light") : t("settings.dark")}
      onClick={() => {
        applyAppearance(dark ? "light" : "dark");
        setDark(!dark);
      }}
    >
      {dark ? <Sun size={14} strokeWidth={1.75} /> : <Moon size={14} strokeWidth={1.75} />}
    </button>
  );
}
