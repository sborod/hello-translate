import { createSignal, createMemo, onMount, onCleanup, Show } from 'solid-js';
import { getConfig, translate, type Config } from './api';
import { browserSpeechAvailable, startBrowserSpeech } from './speech/browser';
import type { SpeechSession } from './speech/types';
import Select from './Select';

export default function App() {
  const [config, setConfig] = createSignal<Config>();
  const [source, setSource] = createSignal('en');
  const [target, setTarget] = createSignal('ru');
  const [text, setText] = createSignal('');
  const [output, setOutput] = createSignal('');
  const [secondary, setSecondary] = createSignal('');
  const [model, setModel] = createSignal('');
  const [compare, setCompare] = createSignal('');
  const [showCompare, setShowCompare] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [compareError, setCompareError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [dark, setDark] = createSignal(false);
  const [voicePhase, setVoicePhase] = createSignal<'idle' | 'listening' | 'finishing'>('idle');
  const [speechAvailable, setSpeechAvailable] = createSignal(false);
  const [continuous, setContinuous] = createSignal(true);
  const [interimResults, setInterimResults] = createSignal(false);
  const [voicePreview, setVoicePreview] = createSignal<string>();
  const locked = () => busy() || voicePhase() !== 'idle';
  let speech: SpeechSession | undefined;
  let held: number | string | undefined;
  let controller: AbortController | undefined;
  let settingsDialog!: HTMLDialogElement;
  const selected = createMemo(() => config()?.models.find(m => m.id === model()));
  const other = createMemo(() => config()?.models.find(m => m.id === compare()));
  const explicitSource = createMemo(() => [selected(), other()].some(m => m?.adapter === 'translategemma'));
  const invalidAutoSource = () => explicitSource() && source() === 'auto';
  const modelOptions = createMemo(() => (config()?.models || []).map(m => ({ value: m.id, label: m.label })));
  const comparisonOptions = createMemo(() => [{ value: '', label: 'None' }, ...modelOptions().filter(m => m.value !== model())]);
  const targetOptions = createMemo(() => (config()?.languages || []).map(l => ({ value: l.code, label: l.name })));
  const sourceOptions = createMemo(() => [
    ...(!explicitSource() || source() === 'auto' ? [{ value: 'auto', label: 'Detect automatically', disabled: explicitSource() }] : []),
    ...targetOptions(),
  ]);
  onMount(async () => {
    setSpeechAvailable(browserSpeechAvailable());
    setContinuous(localStorage.getItem('hello-speech-continuous') !== 'false');
    setInterimResults(localStorage.getItem('hello-speech-interim') === 'true');
    const preference = localStorage.getItem('hello-theme');
    setShowCompare(localStorage.getItem('hello-show-compare') === 'true');
    setDark(preference ? preference === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark() ? 'dark' : 'light';
    try {
      const data = await getConfig();
      setConfig(data); setModel(data.models[0]?.id || '');
      if (!data.models.length) setError('No models configured on the server.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Configuration error.'); }
  });
  function cancelVoice() {
    held = undefined;
    const session = speech;
    speech = undefined;
    setVoicePhase('idle');
    setVoicePreview(undefined);
    session?.cancel();
  }
  function interruptVoice(reason: string) {
    if (voicePhase() === 'idle') return;
    cancelVoice();
    setError('Dictation interrupted (' + reason + '). Try holding the microphone again.');
  }
  function visibilityChanged() {
    if (document.hidden) interruptVoice('page hidden');
  }
  onMount(() => {
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('pagehide', cancelVoice);
    onCleanup(() => {
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('pagehide', cancelVoice);
      cancelVoice();
    });
  });
  function beginVoice(input: number | string) {
    if (locked() || !speechAvailable() || !model() || !config() || source() === 'auto' || source() === target()) return;
    held = input;
    setError('');
    setNotice('');
    setVoicePreview(interimResults() ? '' : undefined);
    setVoicePhase('listening');
    try {
      speech = startBrowserSpeech(source(), {
        onPreview(transcript) {
          setVoicePreview(transcript.slice(0, config()?.maxChars || 12000));
        },
        onResult(transcript) {
          speech = undefined; held = undefined;
          setVoicePreview(undefined);
          setVoicePhase('idle');
          if (transcript.length > (config()?.maxChars || 12000)) {
            setError('Dictation is too long. Try a shorter phrase.');
            return;
          }
          setText(transcript);
          void run();
        },
        onError(message) {
          speech = undefined; held = undefined;
          setVoicePreview(undefined);
          setVoicePhase('idle');
          setError(message);
        },
      }, undefined, { continuous: continuous(), interimResults: interimResults() });
    } catch (e) {
      cancelVoice();
      setError(e instanceof Error ? e.message : 'Could not start speech recognition.');
    }
  }
  function releaseVoice(input: number | string) {
    if (held !== input || !speech) return;
    held = undefined;
    setVoicePhase('finishing');
    speech.stop();
  }
  function theme() {
    setDark(!dark()); document.documentElement.dataset.theme = dark() ? 'dark' : 'light';
    localStorage.setItem('hello-theme', dark() ? 'dark' : 'light');
  }
  function toggleCompare(visible: boolean) {
    if (locked()) return;
    setShowCompare(visible);
    localStorage.setItem('hello-show-compare', String(visible));
    if (!visible) {
      setCompare(''); setSecondary(''); setCompareError('');
    }
  }
  function invalidate() {
    setOutput(''); setSecondary(''); setError(''); setCompareError(''); setNotice('');
  }
  function updateModel(id: string, comparison = false) {
    if (comparison) setCompare(id);
    else { setModel(id); if (compare() === id) setCompare(''); }
    invalidate();
  }
  function changeSource(next: string) {
    setSource(next);
    invalidate();
  }
  function changeTarget(next: string) {
    setTarget(next);
    invalidate();
  }
  function swap() {
    if (source() === 'auto') return;
    const from = source(); setSource(target()); setTarget(from);
    if (output()) setText(output());
    invalidate();
  }
  async function run() {
    if (locked() || !text().trim() || !model() || source() === target() || invalidAutoSource()) return;
    invalidate(); setBusy(true);
    const request = { model: model(), source: source(), target: target(), text: text() };
    controller = new AbortController();
    const signal = controller.signal;
    const report = (e: unknown, setter: (message: string) => void) => {
      if (!signal.aborted) setter(e instanceof Error ? e.message : 'Translation failed.');
    };
    try {
      const jobs = [translate(request, signal, setOutput).catch(e => report(e, setError))];
      if (compare()) jobs.push(translate({ ...request, model: compare() }, signal, setSecondary).catch(e => report(e, setCompareError)));
      await Promise.all(jobs);
    } finally { setBusy(false); controller = undefined; }
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setNotice('Copied to clipboard.'); }
    catch { setNotice('Clipboard unavailable. Select the text to copy it.'); }
  }
  return (
    <div class="min-h-dvh bg-base-200/50 text-base-content">
      <header class="border-b border-base-300 bg-base-100">
        <div class="mx-auto max-w-6xl flex items-center justify-between px-3 sm:px-8 h-16">
          <a href="/" class="flex items-center gap-2 sm:gap-3 font-semibold tracking-tight text-base sm:text-lg"><img src="/icon.svg" alt="" class="w-8 h-8 sm:w-9 sm:h-9 rounded-lg" />HelloTranslate</a>
          <div class="flex items-center gap-1 sm:gap-2">
          <a href="https://github.com/sborod/hello-translate" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm btn-square" aria-label="GitHub" title="Source code on GitHub">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="size-5" aria-hidden="true">
              <path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.8-1.33-3.8-1.33-.51-1.3-1.25-1.64-1.25-1.64-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 1.72 2.63 1.22 3.28.94.1-.73.39-1.22.71-1.5-2.5-.29-5.13-1.25-5.13-5.57 0-1.23.44-2.23 1.16-3.02-.12-.29-.5-1.43.11-2.98 0 0 .95-.3 3.1 1.15a10.77 10.77 0 0 1 5.64 0c2.15-1.46 3.1-1.15 3.1-1.15.61 1.55.23 2.69.11 2.98.72.79 1.16 1.79 1.16 3.02 0 4.33-2.64 5.28-5.15 5.56.4.35.76 1.04.76 2.09v3.08c0 .3.2.65.78.54A11.25 11.25 0 0 0 12 .75Z"/>
            </svg>
          </a>
          <button class="btn btn-ghost btn-sm" onClick={theme} aria-label="Toggle color theme">{dark() ? '☀ Light' : '☾ Dark'}</button>
          <button class="btn btn-ghost btn-sm btn-square" onClick={() => settingsDialog.showModal()} aria-label="Settings" title="Settings">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="size-5" aria-hidden="true">
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.16-.09a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.16.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.16.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.16-.09a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.16.09a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.16-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.16-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.16.09a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>
            </svg>
          </button>
          </div>
        </div>
      </header>
      <dialog ref={settingsDialog} class="modal" aria-labelledby="settings-title">
        <div class="modal-box max-w-sm">
          <div class="flex items-center justify-between mb-5">
            <h2 id="settings-title" class="text-lg font-semibold">Settings</h2>
            <form method="dialog"><button class="btn btn-ghost btn-sm btn-square" aria-label="Close settings">✕</button></form>
          </div>
          <label class="flex items-center justify-between gap-3 text-sm font-medium">
            Show model comparison
            <input type="checkbox" class="toggle" checked={showCompare()} disabled={locked()} onChange={e => toggleCompare(e.currentTarget.checked)} />
          </label>
          <Show when={speechAvailable()}>
            <div class="divider my-3"></div>
            <h3 class="text-sm font-semibold mb-3">Voice input</h3>
            <div class="flex flex-col gap-4">
              <label class="flex items-center justify-between gap-3 text-sm font-medium">
                Continuous recognition
                <input type="checkbox" class="toggle" checked={continuous()} disabled={locked()} onChange={e => {
                  setContinuous(e.currentTarget.checked);
                  localStorage.setItem('hello-speech-continuous', String(e.currentTarget.checked));
                }} />
              </label>
              <label class="flex items-center justify-between gap-3 text-sm font-medium">
                Interim results
                <input type="checkbox" class="toggle" checked={interimResults()} disabled={locked()} onChange={e => {
                  setInterimResults(e.currentTarget.checked);
                  localStorage.setItem('hello-speech-interim', String(e.currentTarget.checked));
                }} />
              </label>
            </div>
          </Show>
        </div>
        <form method="dialog" class="modal-backdrop"><button aria-label="Close settings">close</button></form>
      </dialog>
      <main class="mx-auto max-w-6xl px-4 sm:px-8 py-5 sm:py-8">
        <div class="flex flex-wrap gap-3 items-end mb-4">
          <label class="flex flex-col gap-1 text-sm font-medium">Model
            <Select aria-label="Model" class="select w-full sm:w-56" value={model()} options={modelOptions()} disabled={locked() || !config()} onChange={updateModel} />
          </label>
          <Show when={showCompare()}>
            <label class="flex flex-col gap-1 text-sm font-medium">Compare with
              <Select aria-label="Compare with" class="select w-full sm:w-56" value={compare()} options={comparisonOptions()} disabled={locked() || !config()} onChange={id => updateModel(id, true)} />
            </label>
          </Show>
        </div>
        <section class="rounded-2xl border border-base-300 bg-base-100 shadow-sm overflow-hidden">
          <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-3 sm:p-4 border-b border-base-300">
            <Select aria-label="Source language" class="select w-full" value={source()} options={sourceOptions()} disabled={locked() || !config()} onChange={changeSource} />
            <button class="btn btn-ghost btn-square text-xl" title="Swap languages" aria-label="Swap languages" disabled={locked() || source() === 'auto'} onClick={swap}>⇄</button>
            <Select aria-label="Target language" class="select w-full" value={target()} options={targetOptions()} disabled={locked() || !config()} onChange={changeTarget} />
          </div>
          <div class="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-base-300">
            <div class="flex flex-col min-w-0">
              <textarea aria-label="Text to translate" class="w-full p-5 sm:p-6 min-h-64 text-lg flex-1 bg-transparent" placeholder="Enter text" value={voicePreview() ?? text()} maxLength={config()?.maxChars || 12000} disabled={locked()} onInput={e => {setText(e.currentTarget.value); invalidate();}} onKeyDown={e => {if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {e.preventDefault(); void run();}}}/>
              <div class="flex justify-between items-center px-4 py-3 text-sm opacity-80">
                <div class="flex items-center gap-2 min-w-0">
                  <Show when={speechAvailable()}>
                    <button type="button" class="btn btn-sm btn-square touch-none select-none" classList={{ 'btn-error': voicePhase() === 'listening', 'btn-ghost': voicePhase() !== 'listening' }}
                      style={{ '-webkit-touch-callout': 'none' }}
                      aria-label="Hold to dictate" aria-pressed={voicePhase() === 'listening'}
                      title={source() === 'auto' ? 'Select a source language to dictate' : 'Hold to dictate; your browser may use an online speech service'}
                      disabled={busy() || voicePhase() === 'finishing' || !model() || !config() || source() === 'auto' || source() === target()}
                      onPointerDown={e => {
                        if (!e.isPrimary || e.button !== 0 || locked()) return;
                        e.preventDefault();
                        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
                        beginVoice(e.pointerId);
                      }}
                      onPointerUp={e => releaseVoice(e.pointerId)}
                      onPointerCancel={e => { if (held === e.pointerId) interruptVoice('pointer cancelled'); }}
                      onLostPointerCapture={e => { if (held === e.pointerId) interruptVoice('pointer capture lost'); }}
                      onContextMenu={e => e.preventDefault()}
                      onKeyDown={e => {
                        if (e.key !== ' ' && e.key !== 'Enter') return;
                        e.preventDefault();
                        if (!e.repeat) beginVoice(e.key);
                      }}
                      onKeyUp={e => {
                        if (e.key !== ' ' && e.key !== 'Enter') return;
                        e.preventDefault(); releaseVoice(e.key);
                      }}
                      onBlur={() => { if (typeof held === 'string') interruptVoice('keyboard focus lost'); }}>
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-5" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-3 0h6"/></svg>
                    </button>
                  </Show>
                  <Show when={voicePhase() !== 'idle'} fallback={<span>{text().length} / {config()?.maxChars || 12000}</span>}>
                    <span role="status">{voicePhase() === 'listening' ? 'Listening…' : 'Recognizing…'}</span>
                  </Show>
                </div>
                <button class="btn btn-ghost btn-sm" disabled={!text() || locked()} onClick={() => {setText(''); invalidate();}}>Clear</button>
              </div>
            </div>
            <div class="flex flex-col min-w-0 bg-base-200/30">
              <div aria-label="Translation" class="p-5 sm:p-6 min-h-64 whitespace-pre-wrap wrap-anywhere text-lg flex-1 select-text">
                <Show when={output()} fallback={<span class="opacity-40">Translation</span>}>{output()}</Show>
              </div>
              <div class="flex justify-end px-4 py-3"><button class="btn btn-ghost btn-sm" disabled={!output()} onClick={() => copy(output())}>Copy</button></div>
            </div>
          </div>
        </section>
        <Show when={compare()}>
          <section class="rounded-2xl border border-base-300 bg-base-100 p-5 sm:p-6 mt-4">
            <div class="flex items-center justify-between mb-3"><h2 class="font-medium">{other()?.label}</h2><button class="btn btn-ghost btn-sm" disabled={!secondary()} onClick={() => copy(secondary())}>Copy</button></div>
            <div class="whitespace-pre-wrap wrap-anywhere text-lg min-h-24 select-text">{secondary()}</div>
            <Show when={compareError()}><p role="alert" class="text-error text-sm mt-2">{compareError()}</p></Show>
          </section>
        </Show>
        <div class="flex flex-wrap items-center gap-3 mt-5">
          <Show when={busy()} fallback={<button class="btn btn-primary px-8" title="Ctrl / ⌘ + Enter" disabled={locked() || !text().trim() || !model() || source() === target() || invalidAutoSource()} onClick={run}>Translate</button>}>
            <button class="btn btn-outline" onClick={() => controller?.abort()}>Stop</button><span class="loading loading-dots loading-sm" aria-label="Translating"/>
          </Show>
          <span class="text-sm opacity-60 hidden sm:inline">Ctrl / ⌘ + Enter</span>
          <span class="text-sm" role="status">{notice()}</span>
        </div>
        <Show when={source() === target()}><p class="text-sm mt-3 opacity-70">Choose different languages.</p></Show>
        <Show when={invalidAutoSource()}><p class="text-sm mt-3 opacity-70">Select a source language for this model.</p></Show>
        <Show when={error()}><div class="alert alert-error mt-4 whitespace-pre-wrap wrap-anywhere" role="alert">{error()}</div></Show>
      </main>
    </div>
  );
}
