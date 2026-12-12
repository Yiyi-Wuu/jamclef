// Builds the API server without starting it.
// Keeping "build" separate from "listen" lets tests call routes directly.
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { ErrorResponse, HealthResponse } from "@jamclef/shared";
import type { AudioJobs } from "./audioJobs";
import type { Auth } from "./auth";
import type { Db } from "./db";
import type { AudioStore } from "./storage";
import { RATE_LIMITS } from "./rateLimits";
import { authRoutes } from "./routes/auth";
import { followRoutes } from "./routes/follows";
import { jamListRoutes } from "./routes/jamList";
import { jamRoutes } from "./routes/jams";
import { memberRoutes } from "./routes/members";
import { moderationRoutes } from "./routes/moderation";

/** What the routes need from outside: the database, audio storage, sign-in and the job queue. */
export interface AppDeps {
  db: Db;
  audio: AudioStore;
  auth: Auth;
  jobs: AudioJobs;
}

export function buildApp(deps: AppDeps) {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  // Requests that don't match a route's Zod schema get a 400.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Every failure is sent as { error }. Server errors are logged but sent
  // without details, so internals don't leak.
  app.setErrorHandler((error, request, reply) => {
    // Most errors are Error objects, but some plugins throw plain objects.
    const details = (typeof error === "object" && error !== null ? error : {}) as {
      statusCode?: unknown;
      message?: unknown;
    };
    const status = typeof details.statusCode === "number" ? details.statusCode : 500;
    if (status >= 500) {
      request.log.error(error);
      return reply.code(500).send({ error: "Something went wrong" } satisfies ErrorResponse);
    }
    const message = typeof details.message === "string" ? details.message : "Request failed";
    return reply.code(status).send({ error: message } satisfies ErrorResponse);
  });

  // Counts live in memory, which works for one server. Several servers would
  // need a shared Redis store.
  app.register(rateLimit, {
    max: RATE_LIMITS.perMinute,
    timeWindow: "1 minute",
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      message: `Too many requests. Try again in ${context.after}.`,
    }),
  });

  // A tiny route that says the server is running. Deploy tools ping this.
  app.get("/health", { config: { rateLimit: false } }, async (): Promise<HealthResponse> => {
    return { status: "ok" };
  });

  app.register(authRoutes(deps.auth));
  app.register(jamRoutes(deps));
  app.register(jamListRoutes(deps));
  app.register(moderationRoutes(deps));
  app.register(followRoutes(deps));
  app.register(memberRoutes(deps));

  return app;
}
