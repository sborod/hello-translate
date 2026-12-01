export interface SpeechSession {
  /** Stop listening and deliver a final transcript when ready. */
  stop(): void;
  /** Discard the session without submitting a transcript. */
  cancel(): void;
}

export interface SpeechOptions {
  continuous: boolean;
  interimResults: boolean;
}

export interface SpeechCallbacks {
  onPreview?(transcript: string): void;
  onResult(transcript: string): void;
  onError(message: string): void;
}
