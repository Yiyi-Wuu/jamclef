// The home page once signed in: a New jam button, the jams you started,
// private jams people shared with you, and other people's jams you've added
// layers to.
import { TopBar } from "./components/TopBar";
import { JamSection } from "./components/JamSection";

export function JamsPage() {
  return (
    <main className="page">
      <TopBar current="mine" />
      <div className="page-actions">
        <h1 className="page-title">My jams</h1>
        <a className="play-button new-jam-button" href="/new">
          New jam
        </a>
      </div>
      <JamSection kind="owner" title="Your jams" empty="No jams yet. Start one with New jam." />
      <JamSection
        kind="shared"
        title="Shared with you"
        empty="When someone adds you to a restricted jam, it shows up here."
        hideWhenEmpty
      />
      <JamSection
        kind="contributor"
        title="Jams you've added to"
        empty="When you send layers to someone's jam, it shows up here."
      />
    </main>
  );
}
