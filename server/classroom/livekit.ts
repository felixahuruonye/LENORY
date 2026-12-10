/**
 * LiveKit access tokens for classroom live sessions.
 * Requires LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET on the server.
 */
export type LiveKitTokenResult = {
  token: string;
  url: string;
  roomName: string;
  canPublish: boolean;
};

export function liveKitConfigured(): boolean {
  return !!(
    process.env.LIVEKIT_URL &&
    process.env.LIVEKIT_API_KEY &&
    process.env.LIVEKIT_API_SECRET
  );
}

export async function createClassroomSessionMediaToken(opts: {
  sessionId: string;
  identity: string;
  displayName: string;
  canPublish: boolean;
}): Promise<LiveKitTokenResult> {
  const url = process.env.LIVEKIT_URL || "";
  const apiKey = process.env.LIVEKIT_API_KEY || "";
  const apiSecret = process.env.LIVEKIT_API_SECRET || "";
  if (!url || !apiKey || !apiSecret) {
    const err: any = new Error("LiveKit credentials are not configured on the backend.");
    err.status = 503;
    throw err;
  }

  const roomName = `classroom-session-${opts.sessionId}`;

  // Dynamic import so the server still boots if the package is not installed yet.
  let AccessToken: any;
  try {
    const mod: any = await import("livekit-server-sdk");
    AccessToken = mod.AccessToken || mod.default?.AccessToken;
  } catch (e: any) {
    const err: any = new Error(
      `livekit-server-sdk is not installed: ${e?.message || e}. Run npm install livekit-server-sdk`
    );
    err.status = 503;
    throw err;
  }
  if (!AccessToken) {
    const err: any = new Error("livekit-server-sdk AccessToken export not found");
    err.status = 503;
    throw err;
  }

  const at = new AccessToken(apiKey, apiSecret, {
    identity: opts.identity,
    name: opts.displayName || opts.identity,
    // Short-lived token (~2 hours)
    ttl: "2h",
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: opts.canPublish,
    canPublishData: true,
    canSubscribe: true,
  });

  const token = await at.toJwt();
  return {
    token,
    url,
    roomName,
    canPublish: opts.canPublish,
  };
}
