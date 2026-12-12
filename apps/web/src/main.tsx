// Entry point: picks the page for the address and puts it into #root.
//
//   /jam/<id>   a jam's share link, open to anyone
//   /explore    everyone's public jams, open to anyone
//   /feed       public jams of people you follow (signed in)
//   /new        set up a new jam (signed in)
//   /settings   display name and signing out (signed in)
//   /calibrate  measure recording latency (signed in)
//   /admin      reported jams, for moderators (signed in)
//   anything else: the list of your jams (signed in)
//
// Links between pages load the new page in full, so there's no client-side
// router to keep in sync.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CalibrationPage } from "./CalibrationPage";
import { ExplorePage } from "./ExplorePage";
import { FeedPage } from "./FeedPage";
import { jamIdFromPath } from "./jamPath";
import { JamsPage } from "./JamsPage";
import { ModerationPage } from "./ModerationPage";
import { NewJam } from "./NewJam";
import { SettingsPage } from "./SettingsPage";
import { SharedJam } from "./SharedJam";
import { SignedIn } from "./SignedIn";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/space-grotesk";
import "./palette.css";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

function pageFor(path: string) {
  const jamId = jamIdFromPath(path);
  if (jamId) return <SharedJam jamId={jamId} />;
  const page = path.replace(/\/$/, "");
  if (page === "/explore") return <ExplorePage />;
  if (page === "/feed") {
    return (
      <SignedIn>
        <FeedPage />
      </SignedIn>
    );
  }
  if (page === "/admin") {
    return (
      <SignedIn>
        <ModerationPage />
      </SignedIn>
    );
  }
  if (page === "/settings") {
    return (
      <SignedIn>
        <SettingsPage />
      </SignedIn>
    );
  }
  if (page === "/calibrate") {
    return (
      <SignedIn>
        <CalibrationPage />
      </SignedIn>
    );
  }
  if (page === "/new") {
    return (
      <SignedIn>
        <NewJam />
      </SignedIn>
    );
  }
  return (
    <SignedIn>
      <JamsPage />
    </SignedIn>
  );
}

createRoot(root).render(<StrictMode>{pageFor(window.location.pathname)}</StrictMode>);
