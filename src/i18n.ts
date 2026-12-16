import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import fr from "./locales/fr.json";
import en from "./locales/en.json";

const saved = localStorage.getItem("language");
const system = navigator.language.startsWith("fr") ? "fr" : "en";

void i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, en: { translation: en } },
  lng: saved === "fr" || saved === "en" ? saved : system,
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export default i18n;
