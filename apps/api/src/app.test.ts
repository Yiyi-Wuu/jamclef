import { healthResponseSchema } from "@jamclef/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app";
import type { Db } from "./db";
import { RATE_LIMITS } from "./rateLimits";
import { fakeAudioStore } from "./test/helpers";

describe("GET /health", () => {
  it("returns ok", async () => {
    // This route doesn't touch the database, so an empty stand-in is enough.
    const app = buildApp({ db: {} as Db, audio: fakeAudioStore().store });
    // inject() sends a fake request, so no real network port is needed.
    const res = await app.inject({ method: "GET", url: "/health" });

    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toEqual({ status: "ok" });
    await app.close();
  });
});

describe("rate limits", () => {
  it("refuses upload links past the per-minute limit, with a readable error", async () => {
    const app = buildApp({ db: {} as Db, audio: fakeAudioStore().store });
    const ask = () =>
      app.inject({ method: "POST", url: "/audio-uploads", payload: { byteSize: 100 } });

    for (let i = 0; i < RATE_LIMITS.uploadLinksPerMinute; i++) {
      expect((await ask()).statusCode).toBe(201);
    }
    const refused = await ask();

    expect(refused.statusCode).toBe(429);
    expect(refused.json().error).toMatch(/^Too many requests/);
    expect(refused.headers["retry-after"]).toBeDefined();
    await app.close();
  });

  it("never limits the health check", async () => {
    const app = buildApp({ db: {} as Db, audio: fakeAudioStore().store });
    for (let i = 0; i < RATE_LIMITS.perMinute + 1; i++) {
      expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    }
    await app.close();
  });
});

describe("errors", () => {
  it("sends bad requests back as { error }", async () => {
    const app = buildApp({ db: {} as Db, audio: fakeAudioStore().store });
    const res = await app.inject({ method: "POST", url: "/audio-uploads", payload: {} });

    expect(res.statusCode).toBe(400);
    expect(typeof res.json().error).toBe("string");
    await app.close();
  });
});
