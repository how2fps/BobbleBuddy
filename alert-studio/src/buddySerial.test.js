import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PATTERNS } from './alerts.js';
import { encodeSettings, openBuddy } from './buddySerial.js';

function fakePort(onCommand) {
  const encoder = new TextEncoder();
  let input;
  let isOpen = false;
  return {
    get isOpen() { return isOpen; },
    async open({ baudRate }) { assert.equal(baudRate, 115200); isOpen = true; },
    async close() { isOpen = false; },
    readable: new ReadableStream({ start(controller) { input = controller; } }),
    writable: new WritableStream({
      write(chunk) {
        const [, command, id, payload] = new TextDecoder().decode(chunk).trim().split(' ');
        onCommand({ command, id, payload, reply: value => input.enqueue(encoder.encode(value)) });
      },
    }),
  };
}

test('matches the firmware wire format and rejects an invisible alert', () => {
  assert.equal(encodeSettings(DEFAULT_PATTERNS), '210010010132111');
  assert.throws(() => encodeSettings({
    ...DEFAULT_PATTERNS, parcel: { ...DEFAULT_PATTERNS.parcel, light: 'off' },
  }), /at least one/);
});

test('checks the device and waits for the matching save confirmation', async () => {
  const port = fakePort(({ command, id, payload, reply }) => {
    if (command === 'get') {
      reply('ESP-NOW ready\r\n@buddy1 ');
      reply(`${id} config default\r\n`);
    } else {
      const wrongId = id === '00000000' ? '00000001' : '00000000';
      reply(`@buddy1 ${wrongId} saved 222222222222222\n@buddy1 ${id} saved ${payload}\n`);
    }
  });
  const buddy = await openBuddy(port, () => assert.fail('unexpected disconnect'));
  try {
    assert.equal(await buddy.identify(), 'default');
    await buddy.save(DEFAULT_PATTERNS);
  } finally {
    await buddy.close();
  }
  assert.equal(port.isOpen, false);
});

test('does not claim success after a failed flash write', async () => {
  const port = fakePort(({ id, reply }) => reply(`@buddy1 ${id} error storage\n`));
  const buddy = await openBuddy(port, () => {});
  try {
    await assert.rejects(buddy.save(DEFAULT_PATTERNS), /could not write to flash/);
  } finally {
    await buddy.close();
  }
});
