import { healthResponseSchema } from "@jamclef/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app";

describe("GET /health", () => {
  it("returns ok", async () => {
    const app = buildApp();
    // inject() sends a fake request, so no real network port is needed.
    const res = await app.inject({ method: "GET", url: "/health" });

    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toEqual({ status: "ok" });
    await app.close();
  });
});
