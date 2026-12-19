import React from "react";
import { createRoot } from "react-dom/client";
import i18n from "./i18n";
import { Menu, PredefinedMenuItem } from "@tauri-apps/api/menu";
import "./styles/tokens.css";
import "./styles/app.css";
import { applyAppearance, applyFont, savedAppearance, savedFont } from "./preferences";
import App from "./App";

applyAppearance(savedAppearance());
applyFont(savedFont());

// Menu contextuel réduit : rien sur l'interface ; dans un champ de saisie, Couper / Copier / Coller / Tout sélectionner ;
// sur du texte sélectionné, Copier. Le menu complet de la vue web (Inspecter, Services…) n'apparaît jamais.
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const target = e.target as HTMLElement | null;
  const editable = target?.closest("input, textarea, [contenteditable]:not([contenteditable='false'])");
  const selected = (window.getSelection()?.toString() ?? "") !== "";
  if (!editable && !selected) return;
  void (async () => {
    const t = (key: string) => i18n.t(`contextMenu.${key}`);
    const copy = await PredefinedMenuItem.new({ item: "Copy", text: t("copy") });
    const items = editable
      ? [
          await PredefinedMenuItem.new({ item: "Cut", text: t("cut") }),
          copy,
          await PredefinedMenuItem.new({ item: "Paste", text: t("paste") }),
          await PredefinedMenuItem.new({ item: "Separator" }),
          await PredefinedMenuItem.new({ item: "SelectAll", text: t("selectAll") }),
        ]
      : [copy];
    const menu = await Menu.new({ items });
    await menu.popup();
  })();
});

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
