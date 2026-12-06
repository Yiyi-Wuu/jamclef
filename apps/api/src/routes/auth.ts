// Hands every /api/auth/… request to Better Auth (sign in, the Google
// callback, sign out, "who am I"). Better Auth works with standard web
// Request and Response objects, so this converts Fastify's to and from them.
import type { FastifyPluginAsync } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import type { Auth } from "../auth";

export function authRoutes(auth: Auth): FastifyPluginAsync {
  return async (app) => {
    app.route({
      method: ["GET", "POST"],
      url: "/api/auth/*",
      async handler(request, reply) {
        const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
        const response = await auth.handler(
          new Request(url, {
            method: request.method,
            headers: fromNodeHeaders(request.headers),
            body: request.body ? JSON.stringify(request.body) : undefined,
          }),
        );

        reply.status(response.status);
        response.headers.forEach((value, key) => {
          if (key !== "set-cookie") reply.header(key, value);
        });
        // Several cookies can be set at once; each needs its own header.
        const cookies = response.headers.getSetCookie();
        if (cookies.length > 0) reply.header("set-cookie", cookies);
        return reply.send(response.body ? await response.text() : null);
      },
    });
  };
}
