// Deletes audio nobody uses, so storage doesn't fill up with it:
// - files uploaded but never saved, such as when someone closes the tab
//   before saving
// - AudioFile rows (and their WAV and FLAC) that no jam or layer points at
//   any more
// - pictures no jam cover or profile uses: replaced, removed, or never saved
//
// Everything gets CLEANUP_AFTER_MS of grace first, so a file someone is
// still in the middle of saving is never touched.
//
// The usual alternative is a storage lifecycle rule: uploads land in a
// temporary folder that the storage service empties after a day, and saving
// moves them out. That scales to any number of files with no work here, but
// it needs a copy on every save. Listing the files, as this does, is simpler
// and fine for thousands of files; past millions, the lifecycle rule wins.
import type { Db } from "@jamclef/api/db";
import type { StoredFile } from "@jamclef/api/storage";

/** How old an unused file must be before it's deleted. */
export const CLEANUP_AFTER_MS = 24 * 60 * 60_000;

/** The parts of storage cleanup needs, so tests can keep files in memory. */
export interface CleanupFiles {
  list(prefix: string): AsyncIterable<StoredFile[]>;
  remove(keys: string[]): Promise<void>;
}

export interface CleanupResult {
  /** AudioFile rows deleted because nothing used them. */
  rows: number;
  /** Files deleted from storage. */
  files: number;
}

export async function cleanUpUnusedAudio(
  db: Db,
  files: CleanupFiles,
  now = new Date(),
): Promise<CleanupResult> {
  const cutoff = new Date(now.getTime() - CLEANUP_AFTER_MS);

  // 1. Rows no jam or layer points at. The row goes first: if deleting its
  //    files then fails, step 2 finds them next time as files with no row.
  const unused = { createdAt: { lt: cutoff }, jams: { none: {} }, layers: { none: {} } };
  const rows = await db.audioFile.findMany({ where: unused, select: { key: true, flacKey: true } });
  await db.audioFile.deleteMany({ where: { ...unused, key: { in: rows.map((row) => row.key) } } });
  const rowFiles = rows.flatMap((row) => (row.flacKey ? [row.key, row.flacKey] : [row.key]));
  if (rowFiles.length > 0) await files.remove(rowFiles);

  // 2. Old files no row knows about, as its WAV or its FLAC.
  let deleted = rowFiles.length;
  for await (const page of files.list("audio/")) {
    const old = page.filter((file) => file.lastModified < cutoff).map((file) => file.key);
    if (old.length === 0) continue;
    const known = await db.audioFile.findMany({
      where: { OR: [{ key: { in: old } }, { flacKey: { in: old } }] },
      select: { key: true, flacKey: true },
    });
    const inUse = new Set(known.flatMap((row) => [row.key, row.flacKey]));
    const unknown = old.filter((key) => !inUse.has(key) && !rowFiles.includes(key));
    if (unknown.length > 0) await files.remove(unknown);
    deleted += unknown.length;
  }

  // 3. Old pictures that are neither a jam's cover nor someone's profile picture.
  for await (const page of files.list("covers/")) {
    const old = page.filter((file) => file.lastModified < cutoff).map((file) => file.key);
    if (old.length === 0) continue;
    const [covers, avatars] = await Promise.all([
      db.jam.findMany({ where: { coverKey: { in: old } }, select: { coverKey: true } }),
      db.user.findMany({ where: { avatarKey: { in: old } }, select: { avatarKey: true } }),
    ]);
    const inUse = new Set([
      ...covers.map((jam) => jam.coverKey),
      ...avatars.map((user) => user.avatarKey),
    ]);
    const unused = old.filter((key) => !inUse.has(key));
    if (unused.length > 0) await files.remove(unused);
    deleted += unused.length;
  }
  return { rows: rows.length, files: deleted };
}
