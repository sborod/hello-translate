import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowserSpeech } from '../src/speech/browser.ts';

class MockRecognition {
  static instance;
  constructor() { MockRecognition.instance = this; }
  start() {}
  stop() { this.stops = (this.stops || 0) + 1; }
  abort() { this.aborted = true; }
  result(...segments) {
    this.onresult?.({ results: segments.map(transcript => ({ isFinal: true, 0: { transcript } })) });
  }
}
function setup(language = 'ru', options) {
  const results = [], errors = [], previews = [];
  const session = startBrowserSpeech(language, {
    onResult: text => results.push(text),
    onError: error => errors.push(error),
    onPreview: text => previews.push(text),
  }, MockRecognition, options);
  return { session, recognition: MockRecognition.instance, results, errors, previews };
}

test('waits for release and final recognition, with cumulative segments', () => {
  const { session, recognition, results } = setup();
  assert.equal(recognition.lang, 'ru-RU');
  recognition.onstart();
  recognition.result('Привет');
  assert.deepEqual(results, []);
  session.stop();
  assert.equal(recognition.stops, 1);
  recognition.result('Привет', 'мир');
  assert.deepEqual(results, []);
  recognition.onend();
  assert.deepEqual(results, ['Привет мир']);
  session.stop();
  assert.equal(results.length, 1);
});
test('natural end before release never submits early', () => {
  const { session, recognition, results } = setup();
  recognition.onstart();
  recognition.result('Привет');
  recognition.onend();
  assert.deepEqual(results, []);
  session.stop();
  assert.deepEqual(results, ['Привет']);
});
test('release before permission/start waits and stops after start', () => {
  const { session, recognition, results } = setup();
  session.stop();
  assert.equal(recognition.stops, undefined);
  recognition.onstart();
  assert.equal(recognition.stops, 1);
  recognition.result('Hello');
  recognition.onend();
  assert.deepEqual(results, ['Hello']);
});
test('cancel never submits and detaches callbacks', () => {
  const { session, recognition, results } = setup();
  recognition.onstart();
  recognition.result('secret');
  session.cancel();
  assert.equal(recognition.aborted, true);
  recognition.onend?.();
  session.stop();
  assert.deepEqual(results, []);
});
test('permission errors and empty recognition never translate', () => {
  const a = setup();
  a.recognition.onerror({ error: 'not-allowed' });
  a.session.stop();
  assert.equal(a.errors.length, 1);
  assert.deepEqual(a.results, []);
  const b = setup();
  b.recognition.onstart();
  b.session.stop();
  b.recognition.onend();
  assert.equal(b.errors.length, 1);
  assert.deepEqual(b.results, []);
});
test('auto language is rejected', () => {
  assert.throws(() => setup('auto'), /source language/);
});

test('empty recognition ending before release reports the interruption immediately', () => {
  const { session, recognition, results, errors } = setup();
  recognition.onstart();
  recognition.onend();
  assert.match(errors[0], /early end/);
  session.stop();
  assert.deepEqual(results, []);
  assert.equal(errors.length, 1);
});
test('browser error includes its diagnostic code', () => {
  const { recognition, errors } = setup();
  recognition.onerror({ error: 'service-not-allowed' });
  assert.match(errors[0], /\(service-not-allowed\)/);
});

test('default settings preserve continuous recognition and final-only results', () => {
  const { session, recognition, previews } = setup();
  assert.equal(recognition.continuous, true);
  assert.equal(recognition.interimResults, false);
  recognition.result('Hello');
  assert.deepEqual(previews, []);
  session.cancel();
});
test('interim previews can be revised and never submitted as final text', () => {
  const { session, recognition, results, previews } = setup('ru', { continuous: false, interimResults: true });
  assert.equal(recognition.continuous, false);
  assert.equal(recognition.interimResults, true);
  recognition.onstart();
  recognition.onresult({ results: [{ isFinal: false, 0: { transcript: 'Прив' } }] });
  recognition.onresult({ results: [{ isFinal: false, 0: { transcript: 'Привет' } }] });
  assert.deepEqual(previews, ['Прив', 'Привет']);
  assert.deepEqual(results, []);
  session.stop();
  recognition.result('Привет мир');
  recognition.onend();
  assert.deepEqual(results, ['Привет мир']);
});
test('interim-only result is not translated', () => {
  const { session, recognition, results, errors } = setup('ru', { continuous: true, interimResults: true });
  recognition.onstart();
  recognition.onresult({ results: [{ isFinal: false, 0: { transcript: 'draft' } }] });
  session.stop();
  recognition.onend();
  assert.deepEqual(results, []);
  assert.equal(errors.length, 1);
});
test('browser error includes original message when supplied', () => {
  const { recognition, errors } = setup();
  recognition.onerror({ error: 'aborted', message: 'Underlying service disconnected' });
  assert.match(errors[0], /\(aborted\)/);
  assert.match(errors[0], /Browser: Underlying service disconnected/);
});
test('missing browser message is explicit', () => {
  const { recognition, errors } = setup();
  recognition.onerror({ error: 'aborted', message: '' });
  assert.match(errors[0], /no additional message/);
});
