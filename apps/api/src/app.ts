// Builds the API server without starting it.
// Keeping "build" separate from "listen" lets tests call routes directly.
import Fastify from "fastify";
import type { HealthResponse } from "@jamclef/shared";

export function buildApp() {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  // A tiny route that says the server is running. Deploy tools ping this.
  app.get("/health", async (): Promise<HealthResponse> => {
    return { status: "ok" };
  });

  return app;
}
