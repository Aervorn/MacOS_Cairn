import React from "react";
import { createRoot } from "react-dom/client";
import "./i18n";
import "./styles/tokens.css";
import "./styles/app.css";
import { applyAppearance, applyFont, savedAppearance, savedFont } from "./preferences";
import App from "./App";

applyAppearance(savedAppearance());
applyFont(savedFont());

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
