import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Home } from "./Home";
import { LoginScreen } from "./LoginScreen";

describe("LoginScreen", () => {
  it("offers Google sign-in and says share links don't need an account", () => {
    const html = renderToString(<LoginScreen />);
    expect(html).toContain("Continue with Google");
    expect(html).toContain("doesn&#x27;t need an account");
  });
});

describe("Home", () => {
  // Without a browser the session check never finishes, so Home waits.
  it("waits for the session check before choosing a screen", () => {
    const html = renderToString(<Home />);
    expect(html).toContain("Loading");
    expect(html).not.toContain("Continue with Google");
  });
});
