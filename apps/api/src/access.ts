// What someone may do with a jam. Every route that opens a jam asks here, so
// the rules live in one place:
//
//   owner        everything
//   contributor  open it and add layers (which wait for the owner's approval)
//   listener     open it and play it
//   none         the jam acts as if it doesn't exist (404)
//
// Public and link-only jams: anyone can listen, and anyone signed in can add
// layers. Private jams: only the people the owner added, with the role they
// were given. A jam hidden by a moderator is closed to everyone but its owner.
// Moderators can listen to any jam, so they can review reports.
import type { JamAccess, MemberRole } from "@jamclef/shared";
import { isAdmin } from "./auth";
import type { Viewer } from "./auth";
import type { Db } from "./db";

export type JamRole = "owner" | MemberRole | "none";

/** The parts of a jam row the rules look at. */
export interface JamForAccess {
  id: string;
  ownerId: string;
  access: JamAccess;
  hiddenAt: Date | null;
}

export async function roleIn(db: Db, jam: JamForAccess, viewer: Viewer | null): Promise<JamRole> {
  if (viewer?.id === jam.ownerId) return "owner";
  if (!jam.hiddenAt) {
    if (jam.access !== "private") return viewer ? "contributor" : "listener";
    if (viewer) {
      const member = await db.jamMember.findUnique({
        where: { jamId_email: { jamId: jam.id, email: viewer.email } },
        select: { role: true },
      });
      if (member) return member.role;
    }
  }
  return (await isAdmin(db, viewer)) ? "listener" : "none";
}

/** Whether someone with this role may add layers. */
export function canAddLayers(role: JamRole): boolean {
  return role === "owner" || role === "contributor";
}
