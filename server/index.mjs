import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { adapters, languages, makeMessages } from './prompts.mjs';

const env = process.env;
const maxChars = 12000;
const base = new URL(env.LITELLM_URL || 'http://127.0.0.1:4000/v1');
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error('Invalid LITELLM_URL');
const endpoint = base.href.replace(/\/+$/, '') + '/chat/completions';
const key = env.LITELLM_API_KEY;
if (!key) throw new Error('Set LITELLM_API_KEY.');
const models = JSON.parse(env.MODELS_JSON || '[]');
if (!Array.isArray(models) || !models.length || models.some(m => !m || typeof m.id !== 'string' || !m.id.trim() || typeof m.label !== 'string' || !m.label.trim() || !adapters.includes(m.adapter)) || new Set(models.map(m => m.id)).size !== models.length) throw new Error('Set MODELS_JSON to a nonempty array of unique {id,label,adapter} entries.');
const username = env.AUTH_USER || 'user';
const password = env.AUTH_PASSWORD || '';
if (!password && env.ALLOW_UNAUTHENTICATED !== 'true') throw new Error('Set AUTH_PASSWORD or explicitly set ALLOW_UNAUTHENTICATED=true behind an authenticated reverse proxy.');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  if (!password) return next();
  const given = Buffer.from(req.get('authorization') || '');
  const expected = Buffer.from('Basic ' + Buffer.from(username + ':' + password).toString('base64'));
  if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
  res.set('WWW-Authenticate', 'Basic realm="HelloTranslate", charset="UTF-8"');
  res.set('Cache-Control', 'no-store');
  res.status(401).send('Authentication required.');
});
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.get('/api/config', (_req, res) => res.json({ models: models.map(({ id, label, adapter }) => ({ id, label, adapter })), languages, maxChars }));

let active = 0;
app.post('/api/translate', (req, res, next) => {
  if (req.get('sec-fetch-site') === 'cross-site' || !req.is('application/json')) return res.status(403).json({ error: 'Only same-site JSON requests are accepted.' });
  next();
}, express.json({ limit: '128kb' }), async (req, res) => {
  const { model, source, target, text } = req.body || {};
  const selected = models.find(m => m.id === model);
  if (!selected || typeof text !== 'string' || !text.trim() || text.length > maxChars || typeof source !== 'string' || typeof target !== 'string') return res.status(400).json({ error: 'Invalid translation request.' });
  let messages;
  try { messages = makeMessages(selected.adapter, source, target, text); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  if (active >= 4) return res.status(429).json({ error: 'Translator is busy. Try again shortly.' });
  active++;
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 180000);
  const close = () => abort.abort();
  res.on('close', close);
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST', signal: abort.signal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ model: selected.id, messages, stream: true }),
    });
    if (!upstream.ok || !upstream.body || !upstream.headers.get('content-type')?.includes('text/event-stream')) {
      await upstream.body?.cancel();
      return res.status(502).json({ error: 'Model backend returned an invalid response (' + upstream.status + ').' });
    }
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    if (!res.headersSent && !res.destroyed) res.status(abort.signal.aborted ? 504 : 502).json({ error: 'Model backend unavailable or timed out.' });
    else if (!res.destroyed) res.destroy();
  } finally { clearTimeout(timeout); res.off('close', close); active--; }
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url)), { dotfiles: 'deny' }));
app.use((err, _req, res, _next) => {
  if (!res.headersSent) res.status(err.status === 413 ? 413 : 400).json({ error: 'Invalid or oversized request.' });
});
app.listen(Number(env.PORT || 8080), env.HOST || '127.0.0.1', () => console.log('HelloTranslate listening on port ' + (env.PORT || 8080)));
