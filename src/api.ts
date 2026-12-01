export type Model = { id: string; label: string; adapter: 'generic' | 'hy-mt3' | 'translategemma'; };
export type Language = { code: string; name: string };
export type Config = { models: Model[]; languages: Language[]; maxChars: number };
export type RequestData = { model: string; source: string; target: string; text: string };

export async function getConfig(): Promise<Config> {
  const response = await fetch('/api/config', { cache: 'no-store' });
  if (!response.ok) throw new Error('Cannot load translator configuration (' + response.status + ').');
  return response.json();
}

export async function translate(data: RequestData, signal: AbortSignal, onText: (text: string) => void) {
  const response = await fetch('/api/translate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal,
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.error || 'Translation failed (' + response.status + ').');
  }
  if (!response.body) throw new Error('Streaming is unavailable.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', ended = false, output = '';
  function consume(line: string) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data) return;
    if (data === '[DONE]') { ended = true; return; }
    const event = JSON.parse(data);
    if (event.error) throw new Error('The model returned an error.');
    const choice = event.choices?.[0];
    if (choice?.finish_reason === 'length') throw new Error('Output limit reached; try a shorter text.');
    if (typeof choice?.delta?.content === 'string') {
      output += choice.delta.content; onText(output);
    }
  }
  try {
    while (!ended) {
      const { done, value } = await reader.read();
      if (done) { buffer += decoder.decode(); break; }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) consume(line.trimEnd());
    }
    if (!ended && buffer) consume(buffer.trimEnd());
    if (!ended) throw new Error('The stream ended unexpectedly.');
    if (!output.trim()) throw new Error('The model returned no translation.');
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
