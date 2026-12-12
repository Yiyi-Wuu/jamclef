// Sign-in with Google, through Better Auth. It stores users, sessions and
// linked Google accounts in Postgres (the User, Session, Account and
// Verification tables) and sets the login cookie.
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { fromNodeHeaders } from "better-auth/node";
import { updateProfileSchema } from "@jamclef/shared";
import type { Person } from "@jamclef/shared";
import type { FastifyRequest } from "fastify";
import type { Db } from "./db";

export function createAuth(db: Db, env: NodeJS.ProcessEnv = process.env) {
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  const siteUrl = need("BETTER_AUTH_URL");

  return betterAuth({
    database: prismaAdapter(db, { provider: "postgresql" }),
    secret: need("BETTER_AUTH_SECRET"),
    // The website's address. Auth routes are reached through it at /api/auth.
    baseURL: siteUrl,
    trustedOrigins: [siteUrl],
    // Better Auth skips this check while tests run; keeping it on means the
    // tests cover it too. It blocks sign-ins that would send people to another site.
    advanced: { disableOriginCheck: false },
    hooks: {
      // Better Auth's own "update user" route accepts any fields. This keeps
      // it to a sensible display name, so the photo link can't be changed.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/update-user") return;
        const check = updateProfileSchema.safeParse(ctx.body);
        if (!check.success) {
          throw new APIError("BAD_REQUEST", {
            message: check.error.issues[0]?.message ?? "Invalid profile",
          });
        }
      }),
    },
    socialProviders: {
      google: {
        clientId: need("GOOGLE_CLIENT_ID"),
        clientSecret: need("GOOGLE_CLIENT_SECRET"),
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** The signed-in user. The email (lowercase) finds the jams they were added to; it's never sent to others. */
export type Viewer = Person & { email: string };

/** The signed-in user who sent this request, or null when nobody is signed in. */
export async function viewerOf(auth: Auth, request: FastifyRequest): Promise<Viewer | null> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email: email.toLowerCase() };
}

/** Like viewerOf, but answers 401 when nobody is signed in. */
export async function requireViewer(auth: Auth, request: FastifyRequest): Promise<Viewer> {
  const viewer = await viewerOf(auth, request);
  if (!viewer) throw Object.assign(new Error("Sign in first."), { statusCode: 401 });
  return viewer;
}

/** Whether this user is a moderator. */
export async function isAdmin(db: Db, viewer: Person | null): Promise<boolean> {
  if (!viewer) return false;
  const user = await db.user.findUnique({ where: { id: viewer.id }, select: { isAdmin: true } });
  return user?.isAdmin ?? false;
}

/** Like requireViewer, but also answers 403 unless the user is a moderator. */
export async function requireAdmin(auth: Auth, db: Db, request: FastifyRequest): Promise<Viewer> {
  const viewer = await requireViewer(auth, request);
  if (!(await isAdmin(db, viewer))) {
    throw Object.assign(new Error("Only moderators can do that."), { statusCode: 403 });
  }
  return viewer;
}
