import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import "./index.css";
import { initAnalytics } from "./utils/analytics";
import { initMonitoring } from "./utils/monitoring";

initAnalytics();
initMonitoring();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
