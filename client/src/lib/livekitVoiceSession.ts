/**
 * Chat-page LiveKit voice session (AssemblyAI agent worker).
 * Not used by Classroom — Classroom keeps server/classroom/livekit.ts.
 */
import { Room, RoomEvent, Track, ConnectionState } from "livekit-client";

export type LiveKitVoiceSession = {
  room: Room;
  roomName: string;
  sessionId: string;
  disconnect: () => Promise<void>;
};

export async function connectLenoryVoiceRoom(opts: {
  url: string;
  token: string;
  roomName: string;
  sessionId: string;
  onAgentSpeaking?: (speaking: boolean) => void;
  onDisconnected?: () => void;
  onError?: (message: string) => void;
}): Promise<LiveKitVoiceSession> {
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    audioCaptureDefaults: {
      autoGainControl: true,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  room.on(RoomEvent.Disconnected, () => {
    opts.onDisconnected?.();
  });
  room.on(RoomEvent.MediaDevicesError, (e) => {
    opts.onError?.(String((e as Error)?.message || e));
  });
  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
    const agentSpeaking = speakers.some(
      (p) => p.identity !== room.localParticipant.identity && !p.identity.startsWith("user-"),
    );
    opts.onAgentSpeaking?.(agentSpeaking);
  });
  room.on(RoomEvent.TrackSubscribed, (track) => {
    if (track.kind === Track.Kind.Audio) {
      const el = track.attach();
      el.autoplay = true;
      el.playsInline = true;
      document.body.appendChild(el);
      void el.play().catch(() => undefined);
    }
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    track.detach().forEach((el) => el.remove());
  });

  await room.connect(opts.url, opts.token);
  await room.localParticipant.setMicrophoneEnabled(true);

  return {
    room,
    roomName: opts.roomName,
    sessionId: opts.sessionId,
    disconnect: async () => {
      try {
        await room.localParticipant.setMicrophoneEnabled(false);
      } catch {
        /* ignore */
      }
      room.disconnect();
    },
  };
}

export function isLiveKitRoomConnected(room: Room | null | undefined): boolean {
  return !!room && room.state === ConnectionState.Connected;
}
