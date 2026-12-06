// Entry point: puts the React app into the page's #root element.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { jamIdFromPath } from "./jamPath";
import { SAMPLE_LOOP } from "./loops";
import { SharedJam } from "./SharedJam";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// A share link (/jam/<id>) opens that jam; any other page starts from the sample loop.
const jamId = jamIdFromPath(window.location.pathname);

createRoot(root).render(
  <StrictMode>{jamId ? <SharedJam jamId={jamId} /> : <App loop={SAMPLE_LOOP} />}</StrictMode>,
);
