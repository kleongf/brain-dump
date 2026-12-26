import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { loadSettings } from "./settings";
import { listenForShortcuts } from "./shortcuts";
import { connect } from "./store";
import { followSettings } from "./theme";
import { holdUpdates } from "./updates";
import "./styles.css";

listenForShortcuts();
// What opens at first depends on the settings.
void loadSettings()
  .then(connect)
  .then(() => {
    followSettings();
    holdUpdates();
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
