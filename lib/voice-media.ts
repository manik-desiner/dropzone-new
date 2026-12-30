// Microphone capture for squad voice. Kept free of React and WebRTC setup
// (like the speaker helper below) so the settings can be checked headlessly.
//
// Echo is the #1 squad-voice complaint on phones: if the browser honours
// echoCancellation only "ideally" it can be renegotiated away, and the
// speaker's CLEAR BLUE signal bleeding back into the mic turns into a loud
// loop for everyone. So the constraints demand the full speech-processing
// chain as hard requirements and pin the sample rate to narrowband speech
// (16 kHz). Anything the device cannot do fails loudly in
// getMicrophoneStream's fallbacks instead of silently capturing raw audio
// again. Speech-only capture also keeps fan/room noise out of the upload.
export type MicConstraints = {
  echoCancellation: { exact: boolean };
  noiseSuppression: { exact: boolean };
  autoGainControl: { exact: boolean };
  sampleRate: { exact: number };
  channelCount: { exact: number };
};

export const SPEECH_AUDIO: MicConstraints = {
  echoCancellation: { exact: true },
  noiseSuppression: { exact: true },
  autoGainControl: { exact: true },
  sampleRate: { exact: 16000 },
  channelCount: { exact: 1 },
};

// Capture the mic with speech processing enforced. Devices that cannot
// honour every hard requirement (older browsers, some USB headsets) fall
// back step by step — but echoCancellation stays exact in every attempt:
// a call without echo cancelling is worse than no call at all.
export async function getMicrophoneStream(
  getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream>,
): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    { audio: SPEECH_AUDIO },
    // Drop the sample-rate pin only (some devices offer 48 kHz only).
    {
      audio: {
        echoCancellation: { exact: true },
        noiseSuppression: { exact: true },
        autoGainControl: { exact: true },
        channelCount: { exact: 1 },
      },
    },
    // Last resort: echo cancelling alone, nothing else demanded.
    { audio: { echoCancellation: { exact: true } } },
  ];
  let lastError: unknown = null;
  for (const constraints of attempts) {
    try {
      return await getUserMedia(constraints);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("Microphone unavailable");
}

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
