import type { SpeechCallbacks, SpeechSession, SpeechOptions } from './types';

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { transcript: string };
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

function getConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return;
  const browser = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition || browser.webkitSpeechRecognition;
}

export function browserSpeechAvailable(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && !!getConstructor();
}

const locales: Record<string, string> = {
  en: 'en-US', ru: 'ru-RU', de: 'de-DE', pt: 'pt-PT',
  'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW',
};

const errors: Record<string, string> = {
  'not-allowed': 'Microphone or speech recognition permission denied. Allow access and try again.',
  'service-not-allowed': 'Speech recognition is disabled by your browser or system settings.',
  'audio-capture': 'No microphone is available.',
  'network': 'Browser speech service is unavailable.',
  'no-speech': 'No speech recognized. Try again.',
  'language-not-supported': 'Speech recognition does not support this language.',
  'aborted': 'Speech recognition was interrupted. Try again.',
};

export function startBrowserSpeech(
  language: string,
  callbacks: SpeechCallbacks,
  Constructor = getConstructor(),
  options: SpeechOptions = { continuous: true, interimResults: false },
): SpeechSession {
  if (!Constructor) throw new Error('Browser speech recognition is unavailable.');
  if (!language || language === 'auto') throw new Error('Select a source language to dictate.');
  const recognition = new Constructor();
  recognition.lang = locales[language] || language;
  recognition.continuous = options.continuous;
  recognition.interimResults = options.interimResults;

  let started = false, ended = false, released = false, closed = false;
  let transcript = '';
  let timeout: ReturnType<typeof setTimeout> | undefined;
  function cleanup(abort: boolean) {
    closed = true;
    if (timeout !== undefined) clearTimeout(timeout);
    recognition.onstart = recognition.onend = recognition.onerror = recognition.onresult = null;
    if (abort && !ended) {
      try { recognition.abort(); } catch { /* browser already stopped */ }
    }
  }
  function fail(message: string) {
    if (closed) return;
    cleanup(true);
    callbacks.onError(message);
  }
  function finish() {
    if (closed || !released || !ended) return;
    cleanup(false);
    if (transcript) callbacks.onResult(transcript);
    else callbacks.onError(errors['no-speech']);
  }
  function requestStop() {
    if (closed || ended) return;
    try { recognition.stop(); }
    catch { fail('Could not stop speech recognition. Try again.'); }
  }
  recognition.onstart = () => {
    started = true;
    if (released) requestStop();
  };
  recognition.onresult = event => {
    if (closed) return;
    // Each event contains the session's cumulative final results.
    const segments: string[] = [];
    const preview: string[] = [];
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i];
      const segment = result[0].transcript.trim();
      if (result.isFinal) segments.push(segment);
      preview.push(segment);
    }
    transcript = segments.filter(Boolean).join(' ');
    if (options.interimResults) callbacks.onPreview?.(preview.filter(Boolean).join(' '));
  };
  recognition.onerror = event => {
    // Some engines report no-speech after a pause, even if a phrase was captured.
    if (event.error === 'no-speech' && transcript) return;
    const detail = event.message?.trim();
    fail((errors[event.error] || 'Speech recognition failed. Try again.') + ' (' + event.error + ')' +
      (detail ? '\nBrowser: ' + detail : '\nBrowser: no additional message.'));
  };
  recognition.onend = () => {
    ended = true;
    if (!released && !transcript) {
      fail('Speech recognition ended before capturing a phrase (early end). Try again.');
      return;
    }
    finish(); // A captured phrase must still wait for the user's release.
  };
  try { recognition.start(); }
  catch (error) { cleanup(true); throw error; }

  return {
    stop() {
      if (closed || released) return;
      released = true;
      if (ended) { finish(); return; }
      timeout = setTimeout(() => fail('Speech recognition timed out. Try again.'), 8000);
      if (started) requestStop();
      // If permission/start is still pending, onstart will stop it.
    },
    cancel() {
      if (!closed) cleanup(true);
    },
  };
}
