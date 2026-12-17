/* Réglages d'apparence gardés dans le navigateur de l'app : apparence (clair/sombre) et police de l'interface. */
export type Appearance = "system" | "light" | "dark";

export const savedAppearance = (): Appearance => (localStorage.getItem("appearance") as Appearance) ?? "system";

/** Le thème réellement affiché : le choix de l'utilisateur, ou celui du système */
export const effectiveDark = () => {
  const v = savedAppearance();
  return v === "dark" || (v === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
};

export function applyAppearance(value: Appearance) {
  if (value === "system") {
    localStorage.removeItem("appearance");
    document.documentElement.removeAttribute("data-appearance");
  } else {
    localStorage.setItem("appearance", value);
    document.documentElement.setAttribute("data-appearance", value);
  }
  window.dispatchEvent(new CustomEvent("appearance-changed"));
}

export const savedFont = () => localStorage.getItem("uiFont") ?? "";

export function applyFont(family: string) {
  const clean = family.trim();
  if (clean) localStorage.setItem("uiFont", clean);
  else localStorage.removeItem("uiFont");
  document.documentElement.style.setProperty("--font-ui", clean ? `"${clean}", var(--font-system)` : "var(--font-system)");
}
