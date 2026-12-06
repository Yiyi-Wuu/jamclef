import { HeadObjectCommand, NotFound, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import {
  createDownloadUrl,
  createStorage,
  createUploadUrl,
  getAudioSize,
  newAudioKey,
} from "./storage";
import type { Storage } from "./storage";

const ENV = {
  S3_ENDPOINT: "http://localhost:8333",
  S3_REGION: "us-east-1",
  S3_BUCKET: "jamclef-audio",
  S3_ACCESS_KEY_ID: "test-key",
  S3_SECRET_ACCESS_KEY: "test-secret",
};

/** A storage whose `send` is a fake, so no real server is needed. */
function fakeStorage(send: (command: unknown) => Promise<unknown>): Storage {
  return { client: { send: vi.fn(send) } as unknown as S3Client, bucket: "jamclef-audio" };
}

describe("createStorage", () => {
  it("fails clearly when a setting is missing", () => {
    expect(() => createStorage({ ...ENV, S3_BUCKET: "" })).toThrow("S3_BUCKET is not set");
  });
});

describe("newAudioKey", () => {
  it("makes a different WAV key each time", () => {
    const key = newAudioKey();
    expect(key).toMatch(/^audio\/[0-9a-f-]{36}\.wav$/);
    expect(newAudioKey()).not.toBe(key);
  });
});

describe("createUploadUrl", () => {
  // Signing happens on this computer, so these tests don't need storage running.
  const storage = createStorage(ENV);

  it("points at the file's place in the bucket", async () => {
    const url = new URL(await createUploadUrl(storage, "audio/abc.wav", 1234));
    expect(url.origin).toBe("http://localhost:8333");
    expect(url.pathname).toBe("/jamclef-audio/audio/abc.wav");
  });

  it("expires after five minutes", async () => {
    const url = new URL(await createUploadUrl(storage, "audio/abc.wav", 1234));
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it("signs the file size and type, so storage rejects anything else", async () => {
    const url = new URL(await createUploadUrl(storage, "audio/abc.wav", 1234));
    const signed = url.searchParams.get("X-Amz-SignedHeaders") ?? "";
    expect(signed.split(";")).toEqual(expect.arrayContaining(["content-length", "content-type"]));
  });

  it("doesn't include a checksum made before the file exists", async () => {
    const url = new URL(await createUploadUrl(storage, "audio/abc.wav", 1234));
    const names = [...url.searchParams.keys()].map((name) => name.toLowerCase());
    expect(names.filter((name) => name.includes("checksum"))).toEqual([]);
  });
});

describe("createDownloadUrl", () => {
  it("points at the file and expires after an hour", async () => {
    const url = new URL(await createDownloadUrl(createStorage(ENV), "audio/abc.wav"));
    expect(url.pathname).toBe("/jamclef-audio/audio/abc.wav");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
  });
});

describe("getAudioSize", () => {
  it("asks storage about the right file and returns its size", async () => {
    const storage = fakeStorage(async () => ({ ContentLength: 5000 }));
    expect(await getAudioSize(storage, "audio/abc.wav")).toBe(5000);

    const command = vi.mocked(storage.client.send).mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(HeadObjectCommand);
    expect((command as HeadObjectCommand).input).toEqual({
      Bucket: "jamclef-audio",
      Key: "audio/abc.wav",
    });
  });

  it("returns null when the file isn't there", async () => {
    const storage = fakeStorage(async () => {
      throw new NotFound({ message: "Not Found", $metadata: { httpStatusCode: 404 } });
    });
    expect(await getAudioSize(storage, "audio/missing.wav")).toBeNull();
  });

  it("passes on other storage errors", async () => {
    const storage = fakeStorage(async () => {
      throw new S3ServiceException({
        name: "AccessDenied",
        $fault: "client",
        $metadata: { httpStatusCode: 403 },
      });
    });
    await expect(getAudioSize(storage, "audio/abc.wav")).rejects.toThrow();
  });
});
