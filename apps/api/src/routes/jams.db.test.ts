// Route tests against a real Postgres (`npm run test:db`). Storage is faked
// in memory, so no files are uploaded.
import { randomUUID } from "node:crypto";
import { audioKeySchema, jamSchema, layerSchema } from "@jamclef/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import {
  audioFile,
  fakeAudioJobs,
  fakeAudioStore,
  resetDb,
  signedInUser,
  testAuth,
  testDb,
} from "../test/helpers";

// 120 BPM, 4/4, 4 bars: the loop is 8 s.
const TIMING = { bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 4 };
const MIX = { volume: 0.8, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 };

const db = testDb();
let audio: ReturnType<typeof fakeAudioStore>;
let queue: ReturnType<typeof fakeAudioJobs>["state"];
let app: ReturnType<typeof buildApp>;
/** Signed in as the person who saves the jams in these tests. */
let owner: Awaited<ReturnType<typeof signedInUser>>;
/** Signed in as someone else, who adds layers to the owner's jams. */
let guest: Awaited<ReturnType<typeof signedInUser>>;

beforeEach(async () => {
  await resetDb(db);
  audio = fakeAudioStore();
  const jobs = fakeAudioJobs();
  queue = jobs.state;
  app = buildApp({ db, audio: audio.store, auth: testAuth(db), jobs: jobs.jobs });
  owner = await signedInUser(db, "Ada");
  guest = await signedInUser(db, "Ben");
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

/** Pretends the browser finished uploading a file, and returns its key. */
function uploaded(byteSize = 1000): string {
  const key = `audio/${randomUUID()}.wav`;
  audio.files.set(key, byteSize);
  return key;
}

function postJam(body: object = {}, cookie = owner.cookie) {
  return app.inject({
    method: "POST",
    url: "/jams",
    headers: { cookie },
    payload: { title: "Sunday groove", timing: TIMING, audioKey: uploaded(), layers: [], ...body },
  });
}

async function savedJamId(): Promise<string> {
  const res = await postJam();
  return jamSchema.parse(res.json()).id;
}

function getJam(jamId: string, cookie?: string) {
  return app.inject({ method: "GET", url: `/jams/${jamId}`, headers: cookie ? { cookie } : {} });
}

function review(jamId: string, layerId: string, status: string, cookie = owner.cookie) {
  return app.inject({
    method: "PATCH",
    url: `/jams/${jamId}/layers/${layerId}`,
    headers: { cookie },
    payload: { status },
  });
}

/** A layer the guest added to a new jam of the owner's, waiting for review. */
async function pendingLayer() {
  const jamId = await savedJamId();
  const res = await postLayer(jamId, { name: "Guest bass" }, guest.cookie);
  return { jamId, layer: layerSchema.parse(res.json()) };
}

/** A layer as the website sends it, with its audio already uploaded. */
function newLayer(name: string, overrides: object = {}) {
  return { name, kind: "take", mix: MIX, audioKey: uploaded(), ...overrides };
}

function postLayer(jamId: string, body: object = {}, cookie = owner.cookie) {
  return app.inject({
    method: "POST",
    url: `/jams/${jamId}/layers`,
    headers: { cookie },
    payload: { name: "Bass", kind: "take", mix: MIX, audioKey: uploaded(), ...body },
  });
}

describe("POST /audio-uploads", () => {
  it("hands out a new key and an upload link for that size", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/audio-uploads",
      headers: { cookie: owner.cookie },
      payload: { byteSize: 1234 },
    });

    expect(res.statusCode).toBe(201);
    const { audioKey, uploadUrl } = res.json();
    expect(audioKeySchema.safeParse(audioKey).success).toBe(true);
    expect(uploadUrl).toBe(`http://storage.test/upload/${audioKey}?bytes=1234`);
  });

  it("refuses files over the size limit", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/audio-uploads",
      headers: { cookie: owner.cookie },
      payload: { byteSize: 1_000_000_000 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("needs a signed-in user", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/audio-uploads",
      payload: { byteSize: 1234 },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Sign in first." });
  });
});

describe("POST /jams", () => {
  it("keeps the time signature's bottom number", async () => {
    const timing = { bpm: 90, beatsPerBar: 6, beatUnit: 8, bars: 2 };
    const res = await postJam({ timing });

    expect(res.statusCode).toBe(201);
    expect(jamSchema.parse(res.json()).timing).toEqual(timing);
    expect((await postJam({ timing: { ...timing, beatUnit: 3 } })).statusCode).toBe(400);
  });

  it("saves the jam and returns it with no layers yet", async () => {
    const audioKey = uploaded();
    const res = await postJam({ audioKey });

    expect(res.statusCode).toBe(201);
    const jam = jamSchema.parse(res.json());
    expect(jam.title).toBe("Sunday groove");
    expect(jam.timing).toEqual(TIMING);
    expect(jam.layers).toEqual([]);
    expect(jam.audioUrl).toBe(`http://storage.test/${audioKey}`);
    expect(jam.owner).toEqual(owner.user);
    // Only people with the link find a new jam, until the owner lists it.
    expect(jam.access).toBe("link");
    expect(jam.canAddLayers).toBe(true);
    expect(await db.jam.count()).toBe(1);
  });

  it("needs a signed-in user", async () => {
    const res = await postJam({}, "");
    expect(res.statusCode).toBe(401);
    expect(await db.jam.count()).toBe(0);
  });

  it("saves its layers in the same request, in the order listed", async () => {
    const res = await postJam({ layers: [newLayer("Bass"), newLayer("Drums"), newLayer("Keys")] });

    expect(res.statusCode).toBe(201);
    const jam = jamSchema.parse(res.json());
    expect(jam.layers.map((layer) => layer.name)).toEqual(["Bass", "Drums", "Keys"]);
    expect(jam.layers.every((layer) => layer.jamId === jam.id)).toBe(true);
    // The owner's own layers skip review.
    expect(jam.layers.every((layer) => layer.status === "approved")).toBe(true);
    expect(jam.layers.every((layer) => layer.author.id === owner.user.id)).toBe(true);
    expect(await db.layer.count()).toBe(3);
  });

  it("saves nothing when one layer's audio was never uploaded", async () => {
    const missing = newLayer("Drums", { audioKey: `audio/${randomUUID()}.wav` });
    const res = await postJam({ layers: [newLayer("Bass"), missing] });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toHaveProperty("error");
    expect(await db.jam.count()).toBe(0);
    expect(await db.layer.count()).toBe(0);
  });

  it("saves nothing when one layer doesn't fit in the loop", async () => {
    const tooLong = newLayer("Drums", { mix: { ...MIX, trimEnd: 9 } });
    const res = await postJam({ layers: [newLayer("Bass"), tooLong] });

    expect(res.statusCode).toBe(400);
    expect(await db.jam.count()).toBe(0);
    expect(await db.layer.count()).toBe(0);
  });

  it("refuses a jam whose audio was never uploaded", async () => {
    const res = await postJam({ audioKey: `audio/${randomUUID()}.wav` });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toHaveProperty("error");
    expect(await db.jam.count()).toBe(0);
  });

  it("refuses bad timing before the handler runs", async () => {
    const res = await postJam({ timing: { ...TIMING, bpm: 0 } });
    expect(res.statusCode).toBe(400);
  });
});

describe("POST /jams/:id/layers", () => {
  it("saves the layer and returns it", async () => {
    const jamId = await savedJamId();
    const audioKey = uploaded();
    const res = await postLayer(jamId, { audioKey });

    expect(res.statusCode).toBe(201);
    const layer = layerSchema.parse(res.json());
    expect(layer.jamId).toBe(jamId);
    expect(layer.name).toBe("Bass");
    expect(layer.kind).toBe("take");
    expect(layer.mix).toEqual(MIX);
    expect(layer.audioUrl).toBe(`http://storage.test/${audioKey}`);
    expect(layer.status).toBe("approved");
    expect(await db.layer.count()).toBe(1);
  });

  it("holds a layer from someone else for the owner to review", async () => {
    const { layer } = await pendingLayer();
    expect(layer.status).toBe("pending");
    expect(layer.author).toEqual(guest.user);
  });

  it("needs a signed-in user", async () => {
    const jamId = await savedJamId();
    const res = await postLayer(jamId, {}, "");
    expect(res.statusCode).toBe(401);
    expect(await db.layer.count()).toBe(0);
  });

  it("adds the layer after the jam's existing layers", async () => {
    const saved = await postJam({ layers: [newLayer("Bass"), newLayer("Drums")] });
    const jamId = jamSchema.parse(saved.json()).id;

    expect((await postLayer(jamId, { name: "Keys" })).statusCode).toBe(201);

    const res = await getJam(jamId);
    const names = jamSchema.parse(res.json()).layers.map((layer) => layer.name);
    expect(names).toEqual(["Bass", "Drums", "Keys"]);
  });

  it("says when the jam doesn't exist", async () => {
    const res = await postLayer(randomUUID());

    expect(res.statusCode).toBe(404);
    expect(res.json()).toHaveProperty("error");
  });

  it("refuses a layer that doesn't fit in the loop", async () => {
    const jamId = await savedJamId();
    const res = await postLayer(jamId, { mix: { ...MIX, trimEnd: 9 } });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toHaveProperty("error");
    expect(await db.layer.count()).toBe(0);
  });

  it("refuses a layer whose audio was never uploaded", async () => {
    const jamId = await savedJamId();
    const res = await postLayer(jamId, { audioKey: `audio/${randomUUID()}.wav` });

    expect(res.statusCode).toBe(400);
    expect(await db.layer.count()).toBe(0);
  });
});

describe("GET /jams/:id", () => {
  it("returns the layers of a saved jam in their saved order", async () => {
    const saved = await postJam({
      layers: [newLayer("Keys"), newLayer("Bass"), newLayer("Drums")],
    });
    const jamId = jamSchema.parse(saved.json()).id;

    const res = await getJam(jamId);

    expect(res.statusCode).toBe(200);
    const names = jamSchema.parse(res.json()).layers.map((layer) => layer.name);
    expect(names).toEqual(["Keys", "Bass", "Drums"]);
  });

  it("puts layers in the same position oldest first", async () => {
    const jamId = await savedJamId();
    // Saved newest first, to check the route sorts them.
    for (const [name, createdAt] of [
      ["Drums", "2026-12-03T10:02:00.000Z"],
      ["Bass", "2026-12-03T10:01:00.000Z"],
    ] as const) {
      await db.layer.create({
        data: {
          jamId,
          name,
          kind: "take",
          audioKey: await audioFile(db, uploaded()),
          createdAt,
          authorId: owner.user.id,
          status: "approved",
          ...MIX,
        },
      });
    }

    const res = await getJam(jamId);

    expect(res.statusCode).toBe(200);
    const jam = jamSchema.parse(res.json());
    expect(jam.id).toBe(jamId);
    expect(jam.layers.map((layer) => layer.name)).toEqual(["Bass", "Drums"]);
  });

  it("says when the jam doesn't exist", async () => {
    const res = await app.inject({ method: "GET", url: `/jams/${randomUUID()}` });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toHaveProperty("error");
  });

  it("refuses an id that isn't a UUID", async () => {
    const res = await app.inject({ method: "GET", url: "/jams/not-an-id" });
    expect(res.statusCode).toBe(400);
  });
});

describe("who sees which layers", () => {
  async function namesSeenBy(jamId: string, cookie?: string) {
    const res = await getJam(jamId, cookie);
    return jamSchema.parse(res.json()).layers.map((layer) => `${layer.name} (${layer.status})`);
  }

  it("shows pending layers to the owner and their author, but not to others", async () => {
    const { jamId } = await pendingLayer();
    const stranger = await signedInUser(db, "Cy");

    expect(await namesSeenBy(jamId, owner.cookie)).toEqual(["Guest bass (pending)"]);
    expect(await namesSeenBy(jamId, guest.cookie)).toEqual(["Guest bass (pending)"]);
    expect(await namesSeenBy(jamId, stranger.cookie)).toEqual([]);
    expect(await namesSeenBy(jamId)).toEqual([]);
  });

  it("shows approved layers to everyone", async () => {
    const { jamId, layer } = await pendingLayer();
    await review(jamId, layer.id, "approved");

    expect(await namesSeenBy(jamId)).toEqual(["Guest bass (approved)"]);
  });

  it("shows a declined layer only to its author", async () => {
    const { jamId, layer } = await pendingLayer();
    await review(jamId, layer.id, "declined");

    expect(await namesSeenBy(jamId, guest.cookie)).toEqual(["Guest bass (declined)"]);
    expect(await namesSeenBy(jamId, owner.cookie)).toEqual([]);
    expect(await namesSeenBy(jamId)).toEqual([]);
  });
});

describe("PATCH /jams/:id/layers/:layerId", () => {
  it("lets the owner approve a layer", async () => {
    const { jamId, layer } = await pendingLayer();
    const res = await review(jamId, layer.id, "approved");

    expect(res.statusCode).toBe(200);
    expect(layerSchema.parse(res.json()).status).toBe("approved");
  });

  it("lets the owner decline a layer", async () => {
    const { jamId, layer } = await pendingLayer();
    const res = await review(jamId, layer.id, "declined");

    expect(res.statusCode).toBe(200);
    expect(layerSchema.parse(res.json()).status).toBe("declined");
  });

  it("refuses anyone but the owner, including the layer's author", async () => {
    const { jamId, layer } = await pendingLayer();
    const res = await review(jamId, layer.id, "approved", guest.cookie);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toHaveProperty("error");
    expect((await db.layer.findUniqueOrThrow({ where: { id: layer.id } })).status).toBe("pending");
  });

  it("needs a signed-in user", async () => {
    const { jamId, layer } = await pendingLayer();
    const res = await review(jamId, layer.id, "approved", "");
    expect(res.statusCode).toBe(401);
  });

  it("says when the layer isn't in that jam", async () => {
    const { layer } = await pendingLayer();
    const otherJam = await savedJamId();
    const res = await review(otherJam, layer.id, "approved");
    expect(res.statusCode).toBe(404);
  });

  it("only accepts approved or declined", async () => {
    const { jamId, layer } = await pendingLayer();
    const res = await review(jamId, layer.id, "pending");
    expect(res.statusCode).toBe(400);
  });
});

describe("PATCH /jams/:id", () => {
  function setAccess(jamId: string, access: string, cookie = owner.cookie) {
    return app.inject({
      method: "PATCH",
      url: `/jams/${jamId}`,
      headers: { cookie },
      payload: { access },
    });
  }

  it("lets the owner change who can open the jam", async () => {
    const jamId = await savedJamId();

    for (const access of ["public", "private", "link"] as const) {
      const res = await setAccess(jamId, access);
      expect(res.statusCode).toBe(200);
      expect(jamSchema.parse(res.json()).access).toBe(access);
    }
    expect((await setAccess(jamId, "secret")).statusCode).toBe(400);
  });

  it("refuses anyone but the owner", async () => {
    const jamId = await savedJamId();
    const res = await setAccess(jamId, "public", guest.cookie);

    expect(res.statusCode).toBe(403);
    expect((await db.jam.findUniqueOrThrow({ where: { id: jamId } })).access).toBe("link");
  });

  it("needs a signed-in user", async () => {
    const jamId = await savedJamId();
    expect((await setAccess(jamId, "public", "")).statusCode).toBe(401);
  });

  it("says when the jam doesn't exist", async () => {
    expect((await setAccess(randomUUID(), "public")).statusCode).toBe(404);
  });
});

describe("audio processing", () => {
  it("records each new file as waiting and queues it", async () => {
    const loop = uploaded();
    const drums = newLayer("Drums");
    const res = await postJam({ audioKey: loop, layers: [drums] });

    expect(res.statusCode).toBe(201);
    expect(queue.queued).toEqual([loop, drums.audioKey]);
    const files = await db.audioFile.findMany({ orderBy: { key: "asc" } });
    expect(files.map((file) => [file.key, file.status])).toEqual(
      [loop, drums.audioKey].sort().map((key) => [key, "waiting"]),
    );
  });

  it("queues a layer added later", async () => {
    const jamId = await savedJamId();
    const layer = newLayer("Bass");
    expect((await postLayer(jamId, layer, guest.cookie)).statusCode).toBe(201);
    expect(queue.queued.at(-1)).toBe(layer.audioKey);
  });

  it("still saves when the queue is down, leaving the file waiting for the sweep", async () => {
    queue.failing = true;
    const loop = uploaded();
    const res = await postJam({ audioKey: loop });

    expect(res.statusCode).toBe(201);
    expect(await db.audioFile.findUnique({ where: { key: loop } })).toMatchObject({
      status: "waiting",
    });
  });

  it("gives no FLAC link until the worker has made one", async () => {
    const res = await postJam({ layers: [newLayer("Drums")] });
    const jam = jamSchema.parse(res.json());
    expect(jam.flacUrl).toBeNull();
    expect(jam.layers[0]?.flacUrl).toBeNull();
  });

  it("links to the FLAC copy once it's ready", async () => {
    const loop = uploaded();
    const jamId = jamSchema.parse((await postJam({ audioKey: loop })).json()).id;
    const flacKey = loop.replace(/\.wav$/, ".flac");
    await db.audioFile.update({ where: { key: loop }, data: { status: "ready", flacKey } });

    const jam = jamSchema.parse((await getJam(jamId, owner.cookie)).json());
    expect(jam.flacUrl).toBe(`http://storage.test/${flacKey}`);
    expect(jam.audioUrl).toBe(`http://storage.test/${loop}`);
  });

  it("keeps using the WAV when processing failed", async () => {
    const loop = uploaded();
    const jamId = jamSchema.parse((await postJam({ audioKey: loop })).json()).id;
    await db.audioFile.update({ where: { key: loop }, data: { status: "failed" } });

    expect(jamSchema.parse((await getJam(jamId, owner.cookie)).json()).flacUrl).toBeNull();
  });

  it("doesn't save the jam's file rows when the jam can't be saved", async () => {
    const res = await postJam({
      layers: [newLayer("Drums", { audioKey: `audio/${randomUUID()}.wav` })],
    });
    expect(res.statusCode).toBe(400);
    expect(await db.audioFile.count()).toBe(0);
    expect(queue.queued).toEqual([]);
  });
});

describe("loudness", () => {
  it("sends each file's measured loudness, or null before it's measured", async () => {
    const loop = uploaded();
    const drums = newLayer("Drums");
    const jamId = jamSchema.parse((await postJam({ audioKey: loop, layers: [drums] })).json()).id;
    await db.audioFile.update({ where: { key: drums.audioKey }, data: { loudnessLufs: -14.5 } });

    const jam = jamSchema.parse((await getJam(jamId, owner.cookie)).json());
    expect(jam.loudnessLufs).toBeNull();
    expect(jam.layers[0]?.loudnessLufs).toBe(-14.5);
  });
});

describe("cover pictures", () => {
  /** The first bytes of every JPEG file, then some made-up picture data. */
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

  /** Pretends the browser finished uploading a cover picture, and returns its key. */
  function uploadedCover(bytes = JPEG): string {
    const key = `covers/${randomUUID()}.jpg`;
    audio.contents.set(key, bytes);
    return key;
  }

  function setCover(jamId: string, coverKey: string | null, cookie = owner.cookie) {
    return app.inject({
      method: "PUT",
      url: `/jams/${jamId}/cover`,
      headers: { cookie },
      payload: { coverKey },
    });
  }

  it("hands out a link for uploading a cover", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/cover-uploads",
      headers: { cookie: owner.cookie },
      payload: { byteSize: 150_000 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().coverKey).toMatch(/^covers\/.+\.jpg$/);
  });

  it("refuses a cover over 2 MB", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/cover-uploads",
      headers: { cookie: owner.cookie },
      payload: { byteSize: 3 * 1024 * 1024 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("sets the cover, and everyone sees it", async () => {
    const jamId = await savedJamId();
    const coverKey = uploadedCover();
    const res = await setCover(jamId, coverKey);
    expect(res.statusCode).toBe(200);
    expect(jamSchema.parse(res.json()).coverUrl).toBe(`http://storage.test/${coverKey}`);
    expect(jamSchema.parse((await getJam(jamId)).json()).coverUrl).toBe(
      `http://storage.test/${coverKey}`,
    );
  });

  it("removes the cover", async () => {
    const jamId = await savedJamId();
    await setCover(jamId, uploadedCover());
    const res = await setCover(jamId, null);
    expect(jamSchema.parse(res.json()).coverUrl).toBeNull();
  });

  it("refuses a picture that wasn't uploaded", async () => {
    const jamId = await savedJamId();
    const res = await setCover(jamId, `covers/${randomUUID()}.jpg`);
    expect(res.statusCode).toBe(400);
  });

  it("refuses a file that isn't a JPEG", async () => {
    const jamId = await savedJamId();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const res = await setCover(jamId, uploadedCover(png));
    expect(res.statusCode).toBe(400);
  });

  it("refuses a key that isn't a cover", async () => {
    const jamId = await savedJamId();
    const res = await setCover(jamId, uploaded());
    expect(res.statusCode).toBe(400);
  });

  it("is for the jam's owner only", async () => {
    const jamId = await savedJamId();
    const res = await setCover(jamId, uploadedCover(), guest.cookie);
    expect(res.statusCode).toBe(403);
  });
});

describe("a cover picture saved with a new jam", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

  it("saves the jam with its cover", async () => {
    const coverKey = `covers/${randomUUID()}.jpg`;
    audio.contents.set(coverKey, JPEG);
    const res = await postJam({ coverKey });
    expect(res.statusCode).toBe(201);
    expect(jamSchema.parse(res.json()).coverUrl).toBe(`http://storage.test/${coverKey}`);
  });

  it("saves nothing when the cover wasn't uploaded", async () => {
    const res = await postJam({ coverKey: `covers/${randomUUID()}.jpg` });
    expect(res.statusCode).toBe(400);
    expect(await db.jam.count()).toBe(0);
  });
});

describe("PUT /jams/:id/layers/:layerId/name", () => {
  async function jamWithGuestLayer() {
    const jamId = await savedJamId();
    const audioKey = uploaded();
    const res = await app.inject({
      method: "POST",
      url: `/jams/${jamId}/layers`,
      headers: { cookie: guest.cookie },
      payload: {
        name: "Take 1",
        kind: "take",
        mix: { volume: 1, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 },
        audioKey,
      },
    });
    return { jamId, layerId: layerSchema.parse(res.json()).id };
  }

  function rename(jamId: string, layerId: string, name: string, cookie: string) {
    return app.inject({
      method: "PUT",
      url: `/jams/${jamId}/layers/${layerId}/name`,
      headers: { cookie },
      payload: { name },
    });
  }

  it("lets the layer's author rename it, trimming spaces", async () => {
    const { jamId, layerId } = await jamWithGuestLayer();
    const res = await rename(jamId, layerId, "  Bass line ", guest.cookie);

    expect(res.statusCode).toBe(200);
    expect(layerSchema.parse(res.json()).name).toBe("Bass line");
    expect((await db.layer.findUniqueOrThrow({ where: { id: layerId } })).name).toBe("Bass line");
  });

  it("lets the jam's owner rename anyone's layer", async () => {
    const { jamId, layerId } = await jamWithGuestLayer();
    expect((await rename(jamId, layerId, "Guest bass", owner.cookie)).statusCode).toBe(200);
  });

  it("refuses everyone else, and empty names", async () => {
    const { jamId, layerId } = await jamWithGuestLayer();
    const stranger = await signedInUser(db, "Cy");
    expect((await rename(jamId, layerId, "Mine now", stranger.cookie)).statusCode).toBe(403);
    expect((await rename(jamId, layerId, "   ", guest.cookie)).statusCode).toBe(400);
    expect((await rename(jamId, layerId, "Bass", "")).statusCode).toBe(401);
    expect((await rename(jamId, randomUUID(), "Bass", guest.cookie)).statusCode).toBe(404);
  });
});
