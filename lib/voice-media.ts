// Speaker on/off for squad voice. Kept free of React and WebRTC setup so the
// attach / detach behaviour can be exercised with fake audio elements in Node.
//
// "Off" is a real stop: playback is paused and the remote stream is detached
// from the audio element, not merely muted. "On" attaches the latest remote
// stream (if one has arrived) and starts playback, returning the play promise
// so the caller can surface browser autoplay blocks.
export function setSpeakerOutput(
  audio: HTMLAudioElement,
  stream: MediaStream | null,
  on: boolean,
): Promise<void> | null {
  audio.muted = false;
  audio.volume = 1;
  if (!on) {
    audio.pause();
    audio.srcObject = null;
    return null;
  }
  if (stream && audio.srcObject !== stream) audio.srcObject = stream;
  if (!audio.srcObject) return null;
  return audio.play();
}
