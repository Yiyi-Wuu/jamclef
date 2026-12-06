// The website's side of sign-in. It calls the API's /api/auth routes and
// keeps track of who's signed in.
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
