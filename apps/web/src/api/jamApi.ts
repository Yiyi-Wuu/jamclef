// Calls to the JamClef API. In development Vite forwards /api/… to the API
// server on port 3000 (see vite.config.ts), so the page and the API share an
// address and the browser needs no extra permission to call it.
//
// Every answer is checked against the shared schemas, so a change on the
// server that the website doesn't expect fails loudly here.
import {
  audioUploadResponseSchema,
  errorResponseSchema,
  jamSchema,
  layerSchema,
} from "@jamclef/shared";
import type { CreateJamRequest, CreateLayerRequest, Jam, Layer } from "@jamclef/shared";

const API = "/api";

interface Parser<T> {
  parse(data: unknown): T;
}

async function call<T>(path: string, init: RequestInit, schema: Parser<T>): Promise<T> {
  const response = await fetch(`${API}${path}`, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const problem = errorResponseSchema.safeParse(body);
    throw new Error(
      problem.success ? problem.data.error : `Request failed (HTTP ${response.status})`,
    );
  }
  return schema.parse(body);
}

function postJson<T>(path: string, body: unknown, schema: Parser<T>): Promise<T> {
  return call(
    path,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    schema,
  );
}

/**
 * Uploads one WAV file straight to storage and returns its audioKey.
 * The API only hands out the upload link; the file itself never passes
 * through the API.
 */
export async function uploadAudio(wav: Blob): Promise<string> {
  const { audioKey, uploadUrl } = await postJson(
    "/audio-uploads",
    { byteSize: wav.size },
    audioUploadResponseSchema,
  );
  const response = await fetch(uploadUrl, {
    method: "PUT",
    body: wav,
    headers: { "Content-Type": "audio/wav" },
  });
  if (!response.ok) throw new Error(`Couldn't upload audio (HTTP ${response.status})`);
  return audioKey;
}

export function createJam(body: CreateJamRequest): Promise<Jam> {
  return postJson("/jams", body, jamSchema);
}

export function addLayer(jamId: string, body: CreateLayerRequest): Promise<Layer> {
  return postJson(`/jams/${jamId}/layers`, body, layerSchema);
}

export function getJam(id: string): Promise<Jam> {
  return call(`/jams/${id}`, { method: "GET" }, jamSchema);
}
