// New public jams from the people you follow, newest first.
import { TopBar } from "./components/TopBar";
import { JamSection } from "./components/JamSection";

export function FeedPage() {
  return (
    <main className="page">
      <TopBar current="feed" />
      <h1 className="page-title">Feed</h1>
      <JamSection
        kind="feed"
        title="From people you follow"
        empty="Nothing here yet. Open a jam you like and press Follow next to its owner's name."
      />
    </main>
  );
}
