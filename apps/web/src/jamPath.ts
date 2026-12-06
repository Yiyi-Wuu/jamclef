// Share links look like /jam/6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11.

const JAM_PATH = /^\/jam\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

/** The jam id in a share link's path, or null for any other page. */
export function jamIdFromPath(path: string): string | null {
  return JAM_PATH.exec(path)?.[1]?.toLowerCase() ?? null;
}

export function jamPath(id: string): string {
  return `/jam/${id}`;
}
