/**
 * Browserbase session payload. keepAlive is optional and rejected (HTTP 400)
 * on projects that do not have persistent sessions enabled, so callers can
 * retry the same request without it.
 */
export function buildBrowserSessionBody(opts: {
  projectId?: string;
  viewport?: { width: number; height: number };
  keepAlive?: boolean;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    projectId: opts.projectId,
    browserSettings: {
      viewport: opts.viewport || { width: 1280, height: 800 },
    },
  };
  if (opts.keepAlive === true) body.keepAlive = true;
  return body;
}
