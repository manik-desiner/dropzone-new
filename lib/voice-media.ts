// In-call mic and speaker toggles. Kept free of React and WebRTC setup so the
// muting logic can be exercised with fake tracks and audio elements in Node.

type AudioTrackLike = { enabled: boolean };
type AudioStreamLike = { getAudioTracks(): AudioTrackLike[] };

// Mute / unmute the local microphone at the track level: a disabled track
// sends silence (no voice) to every peer connection using it.
export function setMicrophoneMuted(
  stream: AudioStreamLike,
  muted: boolean,
): number {
  const tracks = stream.getAudioTracks();
  for (const track of tracks) track.enabled = !muted;
  return tracks.length;
}

function streamOf(audio: HTMLAudioElement): AudioStreamLike | null {
  const src: unknown = audio.srcObject;
  if (
    src &&
    typeof src === "object" &&
    typeof (src as AudioStreamLike).getAudioTracks === "function"
  ) {
    return src as AudioStreamLike;
  }
  return null;
}

// Silence a teammate's audio element three ways: mute the element, drop its
// volume to zero, and disable the remote audio track. On unmute all three are
// restored. The caller restarts playback when needed so the sound resumes.
export function setSpeakerMuted(
  audio: HTMLAudioElement,
  muted: boolean,
): void {
  audio.muted = muted;
  audio.volume = muted ? 0 : 1;
  const stream = streamOf(audio);
  if (!stream) return;
  for (const track of stream.getAudioTracks()) track.enabled = !muted;
}
