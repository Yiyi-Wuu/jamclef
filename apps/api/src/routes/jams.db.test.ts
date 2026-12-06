// Route tests against a real Postgres (`npm run test:db`). Storage is faked
// in memory, so no files are uploaded.
import { randomUUID } from "node:crypto";
import { audioKeySchema, jamSchema, layerSchema } from "@jamclef/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { fakeAudioStore, resetDb, testAuth, testDb } from "../test/helpers";

// 120 BPM, 4/4, 4 bars: the loop is 8 s.
const TIMING = { bpm: 120, beatsPerBar: 4, bars: 4 };
const MIX = { volume: 0.8, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 };

const db = testDb();
let audio: ReturnType<typeof fakeAudioStore>;
let app: ReturnType<typeof buildApp>;

beforeEach(async () => {
  await resetDb(db);
  audio = fakeAudioStore();
  app = buildApp({ db, audio: audio.store, auth: testAuth(db) });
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

function postJam(body: object = {}) {
  return app.inject({
    method: "POST",
    url: "/jams",
    payload: { title: "Sunday groove", timing: TIMING, audioKey: uploaded(), layers: [], ...body },
  });
}

async function savedJamId(): Promise<string> {
  const res = await postJam();
  return jamSchema.parse(res.json()).id;
}

/** A layer as the website sends it, with its audio already uploaded. */
function newLayer(name: string, overrides: object = {}) {
  return { name, kind: "take", mix: MIX, audioKey: uploaded(), ...overrides };
}

function postLayer(jamId: string, body: object = {}) {
  return app.inject({
    method: "POST",
    url: `/jams/${jamId}/layers`,
    payload: { name: "Bass", kind: "take", mix: MIX, audioKey: uploaded(), ...body },
  });
}

describe("POST /audio-uploads", () => {
  it("hands out a new key and an upload link for that size", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/audio-uploads",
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
      payload: { byteSize: 1_000_000_000 },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("POST /jams", () => {
  it("saves the jam and returns it with no layers yet", async () => {
    const audioKey = uploaded();
    const res = await postJam({ audioKey });

    expect(res.statusCode).toBe(201);
    const jam = jamSchema.parse(res.json());
    expect(jam.title).toBe("Sunday groove");
    expect(jam.timing).toEqual(TIMING);
    expect(jam.layers).toEqual([]);
    expect(jam.audioUrl).toBe(`http://storage.test/${audioKey}`);
    expect(await db.jam.count()).toBe(1);
  });

  it("saves its layers in the same request, in the order listed", async () => {
    const res = await postJam({ layers: [newLayer("Bass"), newLayer("Drums"), newLayer("Keys")] });

    expect(res.statusCode).toBe(201);
    const jam = jamSchema.parse(res.json());
    expect(jam.layers.map((layer) => layer.name)).toEqual(["Bass", "Drums", "Keys"]);
    expect(jam.layers.every((layer) => layer.jamId === jam.id)).toBe(true);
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
    expect(await db.layer.count()).toBe(1);
  });

  it("adds the layer after the jam's existing layers", async () => {
    const saved = await postJam({ layers: [newLayer("Bass"), newLayer("Drums")] });
    const jamId = jamSchema.parse(saved.json()).id;

    expect((await postLayer(jamId, { name: "Keys" })).statusCode).toBe(201);

    const res = await app.inject({ method: "GET", url: `/jams/${jamId}` });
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

    const res = await app.inject({ method: "GET", url: `/jams/${jamId}` });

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
        data: { jamId, name, kind: "take", audioKey: uploaded(), createdAt, ...MIX },
      });
    }

    const res = await app.inject({ method: "GET", url: `/jams/${jamId}` });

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
