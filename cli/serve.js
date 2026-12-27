// Your model behind the API most apps already speak (OpenAI style), plus a chat page.
import http from 'http'; import fs from 'fs'; import { pick } from '../engine/generate.js'; import { render } from '../engine/chat.js'; import { mulberry } from '../engine/train.js';
export function serve(m, { port = 8080, host = '127.0.0.1', key, cors = false } = {}) {
  const local = ['127.0.0.1', 'localhost', '::1'].includes(host);
  if (!local && !key) throw new Error('listening beyond this computer needs --api-key');
  const id = m.name.split('/').pop(), page = fs.readFileSync(new URL('./serve.html', import.meta.url), 'utf8').replaceAll('{{MODEL}}', id);
  let busy = Promise.resolve();
  const head = (res, code, type, extra = {}) => res.writeHead(code, { 'Content-Type': type, ...(cors ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } : {}), ...extra });
  const json = (res, code, body) => { head(res, code, 'application/json'); res.end(JSON.stringify(body)); };
  const err = (res, code, msg) => json(res, code, { error: { message: msg, type: code === 401 ? 'authentication_error' : 'invalid_request_error' } });
  // writes token by token, yielding to the event loop so streams flush
  async function run(ids, o, onText) {
    const { model, tok } = m, cache = model.newCache(), rand = o.seed != null ? mulberry(o.seed) : Math.random, out = [], stops = [].concat(o.stop || []).filter(Boolean);
    let logits = model.step(ids, cache), shown = 0, text = '', reason = 'length';
    for (let i = 0; i < (o.max_tokens ?? 256); i++) {
      const t = pick(logits, { temperature: o.temperature ?? 0.7, topP: o.top_p ?? 0.95, topK: 40, repetition: o.repetition_penalty ?? 1.1, seen: [...ids, ...out], rand });
      if (m.eos.includes(t)) { reason = 'stop'; break; } out.push(t); text = tok.decode(out, { skipSpecial: true });
      const hit = stops.map(s => text.indexOf(s, Math.max(0, shown - 20))).filter(x => x >= 0).sort((a, b) => a - b)[0];
      if (hit !== undefined) { text = text.slice(0, hit); if (text.length > shown) onText(text.slice(shown)); shown = text.length; reason = 'stop'; break; }
      if (!text.endsWith('\uFFFD')) { const safe = text.length - Math.max(0, ...stops.map(s => s.length - 1)); if (safe > shown) { onText(text.slice(shown, safe)); shown = safe; } }
      await new Promise(r => setImmediate(r)); logits = model.step([t], cache);
    }
    if (text.length > shown) onText(text.slice(shown));
    return { text, reason, prompt: ids.length, completion: out.length };
  }
  const srv = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') { head(res, 204, 'text/plain'); return res.end(); }
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/') { head(res, 200, 'text/html; charset=utf-8'); return res.end(page); }
    if (key && req.headers.authorization !== `Bearer ${key}`) return err(res, 401, 'missing or wrong API key');
    if (req.method === 'GET' && url.pathname === '/v1/models') return json(res, 200, { object: 'list', data: [{ id, object: 'model', owned_by: 'you' }] });
    if (req.method !== 'POST' || !['/v1/chat/completions', '/v1/completions'].includes(url.pathname)) return err(res, 404, `no route ${req.method} ${url.pathname}`);
    let body; try { let s = ''; for await (const c of req) { s += c; if (s.length > 4e6) throw new Error('request too large'); } body = JSON.parse(s); } catch (e) { return err(res, 400, 'body must be JSON: ' + e.message); }
    const chatMode = url.pathname === '/v1/chat/completions';
    let ids; try {
      if (chatMode) { if (!Array.isArray(body.messages) || !body.messages.length) throw new Error('messages must be a non-empty list'); if (!m.chat.template) throw new Error('this model has no chat template: use /v1/completions');
        ids = m.tok.encode(render(m.chat.template, body.messages, { ...m.chat.special, tools: body.tools, add_generation_prompt: true })); }
      else { if (typeof body.prompt !== 'string') throw new Error('prompt must be text'); ids = m.tok.encode(body.prompt, { bos: true }); }
      if (body.max_tokens != null && !(body.max_tokens > 0)) throw new Error('max_tokens must be positive');
    } catch (e) { return err(res, 400, e.message); }
    const rid = (chatMode ? 'chatcmpl-' : 'cmpl-') + Math.random().toString(36).slice(2, 12), created = Math.floor(Date.now() / 1000);
    const done = busy.then(async () => {
      if (body.stream) {
        head(res, 200, 'text/event-stream', { 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const send = (delta, fin = null) => res.write(`data: ${JSON.stringify({ id: rid, object: chatMode ? 'chat.completion.chunk' : 'text_completion', created, model: id, choices: [chatMode ? { index: 0, delta, finish_reason: fin } : { index: 0, text: delta.content || '', finish_reason: fin }] })}\n\n`);
        if (chatMode) send({ role: 'assistant', content: '' });
        const r = await run(ids, body, t => send({ content: t })); send({}, r.reason); res.end('data: [DONE]\n\n');
      } else {
        const r = await run(ids, body, () => {}), usage = { prompt_tokens: r.prompt, completion_tokens: r.completion, total_tokens: r.prompt + r.completion };
        json(res, 200, chatMode ? { id: rid, object: 'chat.completion', created, model: id, choices: [{ index: 0, message: { role: 'assistant', content: r.text }, finish_reason: r.reason }], usage }
          : { id: rid, object: 'text_completion', created, model: id, choices: [{ index: 0, text: r.text, finish_reason: r.reason }], usage });
      }
    }).catch(e => { try { err(res, 500, e.message); } catch {} });
    busy = done;
  });
  srv.listen(port, host, () => console.error(`serving ${id} on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (chat page at /, API at /v1)`));
  return srv;
}
