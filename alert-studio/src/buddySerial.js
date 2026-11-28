import { EVENTS } from './alerts.js';

const fields = [
  ['gentle', 'regular', 'quick'],
  ['steady', 'slow', 'off'],
  ['blue', 'green', 'cyan'],
  ['soft', 'normal', 'bright'],
];

export function encodeSettings(patterns) {
  return EVENTS.map(({ id }) => {
    const { count, pace, light, color, brightness } = patterns[id];
    const values = [pace, light, color, brightness].map((value, i) => fields[i].indexOf(value));
    if (!Number.isInteger(count) || count < 0 || count > 4 || values.includes(-1) || (!count && light === 'off')) {
      throw new Error('Every alert needs a supported color and at least one light or motion cue.');
    }
    return [count, ...values].join('');
  }).join('');
}

const responsePattern = /^@buddy1 ([a-f0-9]{8}) (config|saved|error) ([a-z0-9]+)$/;

export async function openBuddy(port, onDisconnect) {
  await port.open({ baudRate: 115200 });
  if (!port.readable || !port.writable) {
    await port.close();
    throw new Error('The selected USB port is unreadable.');
  }
  const reader = port.readable.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let writer;
  let pending;
  let closed = false;
  let closing;

  function finish(error, value) {
    if (!pending) return;
    const request = pending;
    pending = undefined;
    clearTimeout(request.timeout);
    if (error) request.reject(error);
    else request.resolve(value);
  }

  const reading = (async () => {
    let buffered = '';
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split('\n');
        buffered = lines.pop();
        if (buffered.length > 1024) buffered = '';
        for (const line of lines) {
          const result = responsePattern.exec(line.trim());
          if (!pending || !result || result[1] !== pending.id) continue;
          const [, , status, response] = result;
          if (status === 'error') {
            const reason = {
              invalid: 'Buddy rejected the settings. Check the pattern values and try again.',
              storage: 'Buddy could not write to flash. The previous settings are still in use.',
            }[response] ?? 'Buddy did not understand the settings command.';
            finish(new Error(reason));
          } else if (status === pending.expected) {
            finish(null, response);
          }
        }
      }
    } catch {
      // Serial devices can disappear while read() is pending.
    } finally {
      reader.releaseLock();
      if (!closed) {
        finish(new Error('Bobble Buddy disconnected.'));
        onDisconnect();
        void close().catch(() => {});
      }
    }
  })();

  function close() {
    if (closing) return closing;
    closed = true;
    finish(new Error('Bobble Buddy disconnected.'));
    closing = (async () => {
      await Promise.allSettled([reader.cancel(), writer?.abort()]);
      await reading;
      await port.close();
    })();
    return closing;
  }

  async function request(command, expected, payload = '', timeoutMs = 4000) {
    if (closed || !port.writable) throw new Error('Connect Bobble Buddy first.');
    if (pending || writer) throw new Error('Wait for the current USB request to finish.');
    const id = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
    writer = port.writable.getWriter();
    const currentWriter = writer;
    const response = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error('Bobble Buddy did not reply over USB.')), timeoutMs);
      pending = { id, expected, resolve, reject, timeout };
    });
    const frame = `\n@buddy1 ${command} ${id}${payload ? ' ' + payload : ''}\n`;
    const write = currentWriter.write(encoder.encode(frame)).finally(() => {
      currentWriter.releaseLock();
      writer = undefined;
    });
    try {
      const [reply] = await Promise.all([response, write]);
      return reply;
    } catch (error) {
      if (pending?.id === id) finish(error);
      throw error;
    }
  }

  return {
    async identify() {
      try {
        return await request('get', 'config', '', 1100);
      } catch (error) {
        if (closed || writer) throw error;
        return request('get', 'config');
      }
    },
    async save(patterns) {
      const payload = encodeSettings(patterns);
      const reply = await request('set', 'saved', payload);
      if (reply !== payload) throw new Error('Buddy’s reply did not match the settings. Reconnect and try again.');
    },
    close,
  };
}
