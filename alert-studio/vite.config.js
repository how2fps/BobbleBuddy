import { defineConfig } from 'vite';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { colorRequestError, explicitMotionDesign, makeMessages, parseDesign, preferenceScope, scopedDesignSchema, validateCurrentPatterns } from './src/designer.js';
import { coachTask, isCoachRequest, isPlacementRequest, placementTask } from './src/coach.js';

const modelUrl = 'http://127.0.0.1:4272/v1/chat/completions';
const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

function json(res, status, payload) {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  let length = 0;
  const body = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 8192) throw new Error('Request too large.');
    body.push(chunk);
  }
  return JSON.parse(Buffer.concat(body).toString('utf8'));
}

async function complete(messages, schema, maxTokens, signal, access) {
  const response = await fetch(modelUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
    signal,
    body: JSON.stringify({
      messages,
      response_format: { type: 'json_schema', schema },
      temperature: 0,
      cache_prompt: false,
      max_tokens: maxTokens,
    }),
  });
  if (!response.ok) throw new Error('The local model is still starting or is unavailable. Try again in a moment.');
  const reply = await response.json();
  return reply.choices[0].message.content;
}

function localRequest(validate, invalidMessage, respond) {
  return async (req, res) => {
    const host = req.headers.host;
    if (!loopbackHost.test(host ?? '') || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
      return json(res, 403, { error: 'Open the site on localhost to use your local model.' });
    }
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) {
      return json(res, 405, { error: 'Expected a JSON POST request.' });
    }
    let body;
    try {
      body = await readBody(req);
      if (!validate(body)) throw new Error('Invalid request.');
    } catch {
      return json(res, 400, { error: invalidMessage });
    }
    return respond(res, body);
  };
}

async function runModel(res, { messages, schema, maxTokens, parse, retryMessages }, failureMessage) {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(90000)]);
  try {
    const access = (await readFile(join(process.env.LOCALAPPDATA, 'BobbleBuddy', 'model', 'local-access.key'), 'utf8')).trim();
    for (const retry of [false, true]) {
      const reply = await complete(messages, schema, maxTokens, signal, access);
      try {
        return json(res, 200, parse(reply));
      } catch (error) {
        if (retry) return json(res, 422, { error: failureMessage });
        messages = retryMessages?.() ?? messages.map((message, index) => index === 0 ? {
          ...message, content: `${message.content}\nThe previous answer failed validation. ${error instanceof SyntaxError ? 'Return complete JSON.' : error.message}`,
        } : message);
      }
    }
  } catch (error) {
    if (abort.signal.aborted) return;
    return json(res, 503, { error: error.name === 'TimeoutError' ?
      'The local model took too long. Try a shorter request.' :
      'The local model is offline. Start it with npm run ai:windows, then try again.' });
  }
}

const validateQuickEdit = body => typeof body?.preference === 'string' && Boolean(body.preference.trim()) &&
  body.preference.length <= 360 && validateCurrentPatterns(body.current);

function quickEdit(res, { preference, current }) {
  const colorError = colorRequestError(preference);
  if (colorError) return json(res, 422, { error: colorError });
  const scope = preferenceScope(preference);
  try {
    const explicit = explicitMotionDesign(preference, current, scope);
    if (explicit) return json(res, 200, explicit);
  } catch (error) {
    return json(res, 422, { error: error.message });
  }
  return runModel(res, {
    messages: makeMessages(preference.trim()),
    retryMessages: () => makeMessages(preference.trim(), true),
    schema: scopedDesignSchema(scope),
    maxTokens: 180,
    parse: reply => parseDesign(reply, current, scope),
  }, 'The model did not return usable settings. Try naming the alert and the change you want.');
}

function localModel(server) {
  server.middlewares.use('/api/design', localRequest(validateQuickEdit, 'Enter a preference and check the current pattern settings.', quickEdit));
  server.middlewares.use('/api/coach', localRequest(isCoachRequest, 'Describe what is hard to notice and select which alerts to revise.',
    (res, body) => runModel(res, coachTask(body), 'The model could not design a distinct set. Try describing which cues you notice best.')));
  server.middlewares.use('/api/placement', localRequest(isPlacementRequest, 'Enter a short to-do list.',
    (res, body) => runModel(res, placementTask(body), 'The model could not suggest a placement. Try naming a task with a timer or beep.')));
}

export default defineConfig({
  plugins: [{
    name: 'buddy-local-model',
    configureServer: localModel,
    configurePreviewServer: localModel,
  }],
});
