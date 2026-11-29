import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PATTERNS as current } from './alerts.js';
import { coachTask, isCoachRequest, isPlacementRequest, placementTask } from './coach.js';

const needs = 'Quick flashes are hard to notice, and blue and green look similar.';
const response = patterns => JSON.stringify({ patterns });

test('a first draft must contain three compatible cues that differ without color', () => {
  const { parse } = coachTask({ needs, current });
  assert.deepEqual(parse(response(current)).patterns, current);
  assert.throws(() => parse(response({ door: current.door })), /exactly these complete patterns/);
  assert.throws(() => parse(response({ ...current, timer: { ...current.door, color: 'green' } })), /nod count or light mode/);
  assert.throws(() => parse(response({ ...current, timer: { ...current.timer, light: 'fast' } })), /supported settings/);
});

test('a revision keeps unselected patterns and rejects repeated or colliding cues', () => {
  const revision = { feedback: 'The timer and visitor feel similar. Make the timer use four nods.', targets: ['timer'] };
  const { parse, messages } = coachTask({ needs, current, revision });
  assert.deepEqual(JSON.parse(messages[1].content), { needs, current, revision });
  const timer = { ...current.timer, count: 4 };
  const result = parse(response({ timer }));
  assert.deepEqual(result.patterns, { ...current, timer });
  assert.match(result.explanation, /Updated timer finished\./);
  assert.throws(() => parse(response({ timer, door: current.door })), /exactly these complete patterns/);
  assert.throws(() => parse(response({ timer: current.timer })), /required cue settings/);
});

test('a similarity revision must change motion or light mode', () => {
  const revision = { feedback: 'The timer and visitor feel too similar.', targets: ['timer'] };
  const { parse } = coachTask({ needs, current, revision });
  assert.throws(() => parse(response({ timer: current.timer })), /must visibly change/);
  assert.throws(() => parse(response({ timer: current.parcel })), /nod count or light mode/);
  assert.throws(() => parse(response({ timer: { ...current.timer, color: 'cyan' } })), /not just its color/);
});

test('a first draft schema requires all three patterns and all five settings per cue', () => {
  const { schema } = coachTask({ needs, current });
  assert.deepEqual(schema.properties.patterns.required, ['door', 'parcel', 'timer']);
  assert.deepEqual(schema.properties.patterns.properties.door.required, ['count', 'pace', 'light', 'color', 'brightness']);
});

test('a request for a subtle parcel cue limits its brightness and motion speed', () => {
  const { schema, parse } = coachTask({ needs: `${needs} Keep parcel deliveries subtle.`, current });
  assert.deepEqual(schema.properties.patterns.properties.parcel.properties.brightness.enum, ['soft']);
  assert.throws(() => parse(response(current)), /required cue settings/);
  const parcel = { ...current.parcel, brightness: 'soft' };
  assert.deepEqual(parse(response({ ...current, parcel })).patterns.parcel, parcel);
});

test('request validation rejects invalid revision targets and accepts a short to-do list', () => {
  assert.equal(isCoachRequest({ needs, current }), true);
  assert.equal(isCoachRequest(null), false);
  for (const targets of [[], ['door', 'door'], ['unknown']]) {
    assert.equal(isCoachRequest({ needs, current, revision: { feedback: 'Adjust this.', targets } }), false);
  }
  assert.equal(isPlacementRequest({ tasks: 'Bake bread, water plants.' }), true);
  assert.equal(isPlacementRequest({ tasks: ' ' }), false);
});

test('placement advice includes one usable location or asks for a task with a sound', () => {
  const { parse } = placementTask({ tasks: 'Bake bread, water plants.' });
  assert.deepEqual(parse(JSON.stringify({ status: 'suggestion', task: 'Bake bread', cue: 'Oven timer beep', placement: 'A nearby dry counter' })), {
    task: 'Bake bread', cue: 'Oven timer beep', placement: 'A nearby dry counter',
  });
  assert.match(parse(JSON.stringify({ status: 'clarify', task: '', cue: '', placement: '' })).message, /Which task/);
  assert.throws(() => parse(JSON.stringify({ status: 'suggestion', task: 'Bake bread', cue: 'Oven timer beep', placement: '' })));
});

test('a stated appliance beep calls for a placement, with no forced suggestion for a silent cue', () => {
  const possibleStatuses = tasks => placementTask({ tasks }).schema.properties.status.enum;
  assert.deepEqual(possibleStatuses('Bake bread until the oven timer beeps.'), ['suggestion']);
  assert.deepEqual(possibleStatuses('Fold laundry and water plants.'), ['suggestion', 'clarify']);
  assert.deepEqual(possibleStatuses('My oven does not beep.'), ['suggestion', 'clarify']);
});

test('placement focuses on stated beeps and rejects unrelated manual sounds', () => {
  const tasks = 'Bake bread. My oven timer beeps in the kitchen. Fold laundry and water the plants.';
  const { messages, parse } = placementTask({ tasks });
  assert.equal(JSON.parse(messages[1].content).tasks, 'Bake bread. My oven timer beeps in the kitchen');
  assert.throws(() => parse(JSON.stringify({ status: 'suggestion', task: 'Water plants', cue: 'Running water', placement: 'Near the plants' })), /must be a beep/);
});
