// Sign-in with Google, through Better Auth. It stores users, sessions and
// linked Google accounts in Postgres (the User, Session, Account and
// Verification tables) and sets the login cookie.
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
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
    socialProviders: {
      google: {
        clientId: need("GOOGLE_CLIENT_ID"),
        clientSecret: need("GOOGLE_CLIENT_SECRET"),
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
