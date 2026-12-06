// Entry point: puts the React app into the page's #root element.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Home } from "./Home";
import { jamIdFromPath } from "./jamPath";
import { SharedJam } from "./SharedJam";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// A share link (/jam/<id>) opens that jam for anyone. Any other page is the
// home page, which asks people to sign in first.
const jamId = jamIdFromPath(window.location.pathname);

createRoot(root).render(<StrictMode>{jamId ? <SharedJam jamId={jamId} /> : <Home />}</StrictMode>);
