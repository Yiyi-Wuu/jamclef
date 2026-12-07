// Everyone's public jams, newest first. Open to anyone, signed in or not.
import { TopBar } from "./components/TopBar";
import { JamSection } from "./components/JamSection";

export function ExplorePage() {
  return (
    <main className="page">
      <TopBar current="explore" />
      <h1 className="page-title">Explore</h1>
      <JamSection
        kind="public"
        title="Newest public jams"
        empty="No public jams yet. Owners can list a jam here from its share box."
      />
    </main>
  );
}
