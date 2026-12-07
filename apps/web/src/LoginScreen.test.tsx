import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoginScreen } from "./LoginScreen";
import { SignedIn } from "./SignedIn";

describe("LoginScreen", () => {
  it("offers Google sign-in and says share links don't need an account", () => {
    const html = renderToString(<LoginScreen />);
    expect(html).toContain("Continue with Google");
    expect(html).toContain("doesn&#x27;t need an account");
  });
});

describe("SignedIn", () => {
  // Without a browser the session check never finishes, so it waits.
  it("waits for the session check before choosing a screen", () => {
    const html = renderToString(
      <SignedIn>
        <p>Private page</p>
      </SignedIn>,
    );
    expect(html).toContain("Loading");
    expect(html).not.toContain("Continue with Google");
    expect(html).not.toContain("Private page");
  });
});
