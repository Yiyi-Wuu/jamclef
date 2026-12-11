// The bar at the top of every page: the JamClef name, the Explore, Feed and
// My jams tabs, and the profile menu.
import { AccountMenu } from "./AccountMenu";

export type Tab = "explore" | "feed" | "mine";

interface TopBarProps {
  /** The tab for this page, if it's one of them. */
  current?: Tab;
  /** Asked before signing in or out, since both leave the current mix. */
  unsavedWork?: boolean;
}

const TABS: { tab: Tab; label: string; href: string }[] = [
  { tab: "explore", label: "Explore", href: "/explore" },
  { tab: "feed", label: "Feed", href: "/feed" },
  { tab: "mine", label: "My jams", href: "/" },
];

export function TopBar({ current, unsavedWork = false }: TopBarProps) {
  return (
    <header className="top-bar">
      <a className="home-link" href="/">
        JamClef
      </a>
      <nav className="tabs" aria-label="Main">
        {TABS.map(({ tab, label, href }) => (
          <a
            key={tab}
            className="tab"
            href={href}
            aria-current={current === tab ? "page" : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      <AccountMenu unsavedWork={unsavedWork} />
    </header>
  );
}
