// Calls to the JamClef API. In development Vite forwards /api/… to the API
// server on port 3000 (see vite.config.ts), so the page and the API share an
// address and the browser needs no extra permission to call it.
//
// Every answer is checked against the shared schemas, so a change on the
// server that the website doesn't expect fails loudly here.
import {
  audioUploadResponseSchema,
  errorResponseSchema,
  jamListSchema,
  meSchema,
  reportedJamListSchema,
  jamSchema,
  layerSchema,
} from "@jamclef/shared";
import type {
  CreateJamRequest,
  CreateLayerRequest,
  Jam,
  JamList,
  JamListQuery,
  CreateReportRequest,
  Me,
  ModerateJamRequest,
  ReportedJamList,
  Layer,
  ReviewLayerRequest,
  UpdateJamRequest,
} from "@jamclef/shared";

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

function sendJson<T>(method: string, path: string, body: unknown, schema: Parser<T>): Promise<T> {
  return call(
    path,
    { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    schema,
  );
}

function postJson<T>(path: string, body: unknown, schema: Parser<T>): Promise<T> {
  return sendJson("POST", path, body, schema);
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

/** The jam's owner approves or declines a layer someone else added. */
export function reviewLayer(
  jamId: string,
  layerId: string,
  status: ReviewLayerRequest["status"],
): Promise<Layer> {
  return sendJson("PATCH", `/jams/${jamId}/layers/${layerId}`, { status }, layerSchema);
}

export function getJam(id: string): Promise<Jam> {
  return call(`/jams/${id}`, { method: "GET" }, jamSchema);
}

/** One page of the signed-in user's jams, newest first. */
export function listJams(role: JamListQuery["role"], cursor?: string): Promise<JamList> {
  const query = new URLSearchParams({ role, ...(cursor ? { cursor } : {}) });
  return call(`/me/jams?${query}`, { method: "GET" }, jamListSchema);
}

/** One page of everyone's public jams, newest first. */
export function exploreJams(cursor?: string): Promise<JamList> {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  return call(`/jams${query}`, { method: "GET" }, jamListSchema);
}

/** The owner lists or unlists their jam on the Explore page. */
export function updateJam(jamId: string, changes: UpdateJamRequest): Promise<Jam> {
  return sendJson("PATCH", `/jams/${jamId}`, changes, jamSchema);
}

/** For answers with no body (HTTP 204). */
const NO_CONTENT: Parser<void> = { parse: () => undefined };

/** The signed-in user, and whether they're a moderator. */
export function getMe(): Promise<Me> {
  return call("/me", { method: "GET" }, meSchema);
}

/** Flags a jam for the moderators. */
export function reportJam(jamId: string, report: CreateReportRequest): Promise<void> {
  return postJson(`/jams/${jamId}/reports`, report, NO_CONTENT);
}

/** Moderators: jams with open reports, most reported first. */
export function listReportedJams(): Promise<ReportedJamList> {
  return call("/admin/reports", { method: "GET" }, reportedJamListSchema);
}

/** Moderators: hide a jam, dismiss its reports, or put it back. */
export function moderateJam(jamId: string, action: ModerateJamRequest["action"]): Promise<void> {
  return postJson(`/admin/jams/${jamId}/moderate`, { action }, NO_CONTENT);
}
