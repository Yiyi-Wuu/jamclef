// Builds the API server without starting it.
// Keeping "build" separate from "listen" lets tests call routes directly.
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { HealthResponse } from "@jamclef/shared";
import type { Db } from "./db";
import type { AudioStore } from "./storage";
import { jamRoutes } from "./routes/jams";

/** What the routes need from outside: the database and audio storage. */
export interface AppDeps {
  db: Db;
  audio: AudioStore;
}

export function buildApp(deps: AppDeps) {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  // Routes check requests, and the answers they send, against their Zod
  // schemas. A request that doesn't match gets a 400 before the handler runs.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // A tiny route that says the server is running. Deploy tools ping this.
  app.get("/health", async (): Promise<HealthResponse> => {
    return { status: "ok" };
  });

  app.register(jamRoutes(deps));

  return app;
}
