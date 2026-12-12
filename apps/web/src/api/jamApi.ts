// Calls to the JamClef API. In development Vite forwards /api/… to the API
// server on port 3000 (see vite.config.ts), so the page and the API share an
// address and the browser needs no extra permission to call it.
//
// Every answer is checked against the shared schemas, so a change on the
// server that the website doesn't expect fails loudly here.
import {
  audioUploadResponseSchema,
  coverUploadResponseSchema,
  followStatusSchema,
  errorResponseSchema,
  hiddenJamListSchema,
  jamListSchema,
  jamMemberListSchema,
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
  JamMemberList,
  MemberRole,
  CreateReportRequest,
  FollowStatus,
  JamSearch,
  HiddenJamList,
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

/** Uploads one cover picture (a JPEG) straight to storage and returns its coverKey. */
export async function uploadCover(jpeg: Blob): Promise<string> {
  const { coverKey, uploadUrl } = await postJson(
    "/cover-uploads",
    { byteSize: jpeg.size },
    coverUploadResponseSchema,
  );
  const response = await fetch(uploadUrl, {
    method: "PUT",
    body: jpeg,
    headers: { "Content-Type": "image/jpeg" },
  });
  if (!response.ok) throw new Error(`Couldn't upload the picture (HTTP ${response.status})`);
  return coverKey;
}

/** The jam's owner sets its cover picture, or removes it with null. */
export function setCover(jamId: string, coverKey: string | null): Promise<Jam> {
  return sendJson("PUT", `/jams/${jamId}/cover`, { coverKey }, jamSchema);
}

export function createJam(body: CreateJamRequest): Promise<Jam> {
  return postJson("/jams", body, jamSchema);
}

export function addLayer(jamId: string, body: CreateLayerRequest): Promise<Layer> {
  return postJson(`/jams/${jamId}/layers`, body, layerSchema);
}

/** The jam's owner approves or declines a layer someone else added. */
/** The layer's author or the jam's owner renames a saved layer. */
export function renameLayer(jamId: string, layerId: string, name: string): Promise<Layer> {
  return sendJson("PUT", `/jams/${jamId}/layers/${layerId}/name`, { name }, layerSchema);
}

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

/** One page of everyone's public jams matching `search`, newest first. */
export function exploreJams(cursor?: string, search: JamSearch = {}): Promise<JamList> {
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  for (const [name, value] of Object.entries(search)) {
    if (value !== undefined && value !== "") params.set(name, String(value));
  }
  const query = params.size > 0 ? `?${params}` : "";
  return call(`/jams${query}`, { method: "GET" }, jamListSchema);
}

/** One page of public jams by people the signed-in user follows, newest first. */
export function feedJams(cursor?: string): Promise<JamList> {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  return call(`/feed${query}`, { method: "GET" }, jamListSchema);
}

/** Whether the viewer follows this user, and how many people do. */
export function getFollowStatus(userId: string): Promise<FollowStatus> {
  return call(`/users/${encodeURIComponent(userId)}/follow`, { method: "GET" }, followStatusSchema);
}

/** Follows or unfollows this user. */
export function setFollowing(userId: string, following: boolean): Promise<void> {
  return call(
    `/users/${encodeURIComponent(userId)}/follow`,
    { method: following ? "PUT" : "DELETE" },
    NO_CONTENT,
  );
}

/** The owner changes who can open their jam. */
export function updateJam(jamId: string, changes: UpdateJamRequest): Promise<Jam> {
  return sendJson("PATCH", `/jams/${jamId}`, changes, jamSchema);
}

/** For answers with no body (HTTP 204). */
const NO_CONTENT: Parser<void> = { parse: () => undefined };

/** The signed-in user, whether they're a moderator, and their photo. */
export function getMe(): Promise<Me> {
  return call("/me", { method: "GET" }, meSchema);
}

/** Sets the signed-in user's profile picture (uploaded with uploadCover), or removes it with null. */
export function setAvatar(avatarKey: string | null): Promise<Me> {
  return sendJson("PUT", "/me/avatar", { avatarKey }, meSchema);
}

/** The owner: the people a jam is shared with. */
export function listMembers(jamId: string): Promise<JamMemberList> {
  return call(`/jams/${jamId}/members`, { method: "GET" }, jamMemberListSchema);
}

/** The owner adds someone to a jam by email, or changes their role. */
export function shareJam(jamId: string, email: string, role: MemberRole): Promise<JamMemberList> {
  return sendJson("PUT", `/jams/${jamId}/members`, { email, role }, jamMemberListSchema);
}

/** The owner removes someone from a jam. */
export function unshareJam(jamId: string, email: string): Promise<JamMemberList> {
  return sendJson("DELETE", `/jams/${jamId}/members`, { email }, jamMemberListSchema);
}

/** Flags a jam for the moderators. */
export function reportJam(jamId: string, report: CreateReportRequest): Promise<void> {
  return postJson(`/jams/${jamId}/reports`, report, NO_CONTENT);
}

/** Moderators: jams with open reports, most reported first. */
export function listReportedJams(): Promise<ReportedJamList> {
  return call("/admin/reports", { method: "GET" }, reportedJamListSchema);
}

/** Deletes the signed-in user's account, their jams and their layers. */
export function deleteAccount(): Promise<void> {
  return call("/me", { method: "DELETE" }, NO_CONTENT);
}

/** Moderators: jams that are hidden, to put back. */
export function listHiddenJams(): Promise<HiddenJamList> {
  return call("/admin/hidden-jams", { method: "GET" }, hiddenJamListSchema);
}

/** Moderators: hide a jam, dismiss its reports, or put it back. */
export function moderateJam(jamId: string, action: ModerateJamRequest["action"]): Promise<void> {
  return postJson(`/admin/jams/${jamId}/moderate`, { action }, NO_CONTENT);
}
