// Sign-in routes against a real Postgres. Google itself isn't called: these
// check the parts that happen on this server.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import {
  fakeAudioJobs,
  fakeAudioStore,
  resetDb,
  signedInUser,
  TEST_SITE_URL,
  testAuth,
  testDb,
} from "../test/helpers";

const db = testDb();
let app: ReturnType<typeof buildApp>;

beforeEach(async () => {
  await resetDb(db);
  app = buildApp({
    db,
    audio: fakeAudioStore().store,
    auth: testAuth(db),
    jobs: fakeAudioJobs().jobs,
  });
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /api/auth/get-session", () => {
  it("says nobody is signed in when there's no login cookie", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/get-session" });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toBeNull();
  });
});

describe("POST /api/auth/sign-in/social", () => {
  function signIn(callbackURL = `${TEST_SITE_URL}/`) {
    return app.inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      headers: { origin: TEST_SITE_URL },
      payload: { provider: "google", callbackURL },
    });
  }

  it("sends the browser to Google with this site's callback address", async () => {
    const res = await signIn();

    expect(res.statusCode).toBe(200);
    const google = new URL(res.json().url);
    expect(google.hostname).toBe("accounts.google.com");
    expect(google.searchParams.get("client_id")).toBe("test-client-id");
    // Must match the redirect URI registered with Google exactly.
    expect(google.searchParams.get("redirect_uri")).toBe(
      `${TEST_SITE_URL}/api/auth/callback/google`,
    );
    // A random value Google sends back, so the callback can be matched to
    // this sign-in and not one started by another site.
    expect(google.searchParams.get("state")).toBeTruthy();
  });

  it("won't send people to another website after signing in", async () => {
    const res = await signIn("https://evil.example/");
    expect(res.statusCode).toBe(403);
  });
});

describe("POST /api/auth/update-user", () => {
  async function rename(body: object) {
    const { user, cookie } = await signedInUser(db, "Ada");
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/update-user",
      headers: { cookie, origin: TEST_SITE_URL },
      payload: body,
    });
    const saved = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    return { res, saved };
  }

  it("changes the signed-in user's display name", async () => {
    const { res, saved } = await rename({ name: "Ada L." });
    expect(res.statusCode).toBe(200);
    expect(saved.name).toBe("Ada L.");
  });

  it("refuses an empty or very long name", async () => {
    for (const name of ["", "x".repeat(51), "  Ada  "]) {
      const { res, saved } = await rename({ name });
      expect(res.statusCode).toBe(400);
      expect(saved.name).toBe("Ada");
    }
  });

  it("won't change anything but the name", async () => {
    const { res, saved } = await rename({ name: "Ada", image: "https://evil.example/x.png" });
    expect(res.statusCode).toBe(400);
    expect(saved.image).toBeNull();
  });

  it("needs a signed-in user", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/update-user",
      headers: { origin: TEST_SITE_URL },
      payload: { name: "Ada" },
    });
    expect(res.statusCode).toBe(401);
  });
});
