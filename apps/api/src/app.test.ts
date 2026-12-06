import { healthResponseSchema } from "@jamclef/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app";
import type { Db } from "./db";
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
