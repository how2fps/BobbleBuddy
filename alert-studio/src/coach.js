import { EVENTS } from './alerts.js';
import { designSchema, preferenceScope, validateCurrentPatterns } from './designer.js';

export const NEEDS_LIMIT = 600;
export const FEEDBACK_LIMIT = 360;
export const TASKS_LIMIT = 800;
export const alertIds = EVENTS.map(({ id }) => id);

const objectSchema = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

export function isCoachRequest(body) {
  if (!isRecord(body)) return false;
  const { needs, current, revision } = body;
  if (!isText(needs, NEEDS_LIMIT) || !validateCurrentPatterns(current)) return false;
  if (revision === undefined) return true;
  return isRecord(revision) && isText(revision.feedback, FEEDBACK_LIMIT) &&
    Array.isArray(revision.targets) && revision.targets.length > 0 && revision.targets.length <= alertIds.length &&
    new Set(revision.targets).size === revision.targets.length && revision.targets.every(id => alertIds.includes(id));
}

export const isPlacementRequest = body => isRecord(body) && isText(body.tasks, TASKS_LIMIT);

function readResult(raw, fields) {
  const value = JSON.parse(raw);
  if (!isRecord(value) || Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) {
    throw new Error('Return only the expected JSON fields.');
  }
  return value;
}

const statusSchema = { enum: ['suggestion', 'clarify'] };

export function coachTask({ needs, current, revision }) {
  const targets = revision?.targets ?? alertIds;
  const quietAlerts = revision ? [] : quietAlertIds(needs);
  const requiredSettings = Object.fromEntries(targets.map(id => [id, quietAlerts.includes(id) ? { brightness: 'soft', pace: 'gentle' } : {}]));
  if (revision && targets.length === 1) requiredSettings[targets[0]] = explicitRevisionMotion(revision.feedback);
  const properties = Object.fromEntries(targets.map(id => [id, objectSchema({
    ...designSchema.properties[id].properties,
    ...Object.fromEntries(Object.entries(requiredSettings[id]).map(([key, value]) => [key, { enum: [value] }])),
  })]));
  return {
    schema: objectSchema({ patterns: objectSchema(properties) }),
    maxTokens: 240,
    messages: [
      { role: 'system', content: [
        'Design accessible visual alerts for BobbleBuddy. Door means visitor, parcel means delivery, timer means a sound near an appliance. The needs text describes cues the user finds hard to notice; avoid relying on those cues.',
        'For a first draft return all three patterns. For a revision return only the selected patterns and keep the original accessibility needs in mind. Include all five settings in each returned pattern.',
        'Current patterns, if provided, are the previous draft, not preferences. Prioritize what the user asks to change in the feedback. If the user says cues are too similar, change the selected cue’s nods or light mode instead of just its color or brightness.',
        'Infer settings from phrases like easy to notice or subtle. If color differences are hard to notice, prefer the same light color and vary the nod counts. If fast flashes are hard to notice, use steady light or a slow pulse. A subtle cue can be a slow, soft pulse with zero nods.',
        'Each pair must differ in nod count or light mode, even without color. Count 0 means head still. Light slow means a slow pulse. Never turn off both cues.',
        'Choose the settings yourself based on the user’s needs and the supported choices in the schema.',
      ].join(' ') },
      { role: 'user', content: JSON.stringify({ needs, ...(revision && { current, revision }) }) },
    ],
    parse(raw) {
      const { patterns: proposed } = readResult(raw, ['patterns']);
      if (!isRecord(proposed) || Object.keys(proposed).length !== targets.length || !targets.every(id => Object.hasOwn(proposed, id))) {
        throw new Error(`Return exactly these complete patterns: ${targets.join(', ')}.`);
      }
      const patterns = { ...current, ...proposed };
      if (!validateCurrentPatterns(patterns)) throw new Error('Return all five supported settings and keep at least one cue per alert.');
      if (targets.some(id => Object.entries(requiredSettings[id]).some(([key, value]) => patterns[id][key] !== value))) {
        throw new Error('Use the required cue settings from the schema.');
      }
      const cues = alertIds.map(id => `${patterns[id].count}:${patterns[id].light}`);
      if (new Set(cues).size !== alertIds.length) throw new Error('Each pair must differ in nod count or light mode after merging with the unselected patterns.');
      const changed = EVENTS.filter(({ id }) => !sameVisibleCue(patterns[id], current[id]));
      if (revision && !changed.length) {
        throw new Error('The revision must visibly change at least one selected alert.');
      }
      if (revision && /\b(?:too similar|feel(?:s)? the same|tell (?:them|the cues) apart|mixed up)\b/i.test(revision.feedback) &&
          targets.every(id => motionAndLight(patterns[id]) === motionAndLight(current[id]))) {
        throw new Error('Change the motion or light mode of a selected cue, not just its color or brightness.');
      }
      const distinct = new Set(alertIds.map(id => patterns[id].count)).size === alertIds.length ?
        'The alerts use different nod counts, so you can tell them apart without relying on color.' :
        'Compare the nod counts and light modes to tell the alerts apart without relying on color.';
      const explanation = revision ? `Updated ${changed.map(({ name }) => name.toLowerCase()).join(', ')}. ${distinct}` : distinct;
      return { explanation, patterns };
    },
  };
}

function quietAlertIds(needs) {
  return needs.split(/[,.!?;\n]/).flatMap(clause => {
    const directive = clause.match(/\b(?:keep|make|give|want|prefer)\b.*/i)?.[0];
    if (!directive || /\b(?:no|not|or)\b/i.test(directive) || !/\b(?:subtle|unobtrusive|low[- ]key|less (?:aggressive|intense))\b/i.test(directive)) return [];
    const { ids, namedCount } = preferenceScope(directive);
    return namedCount === 1 ? ids : [];
  });
}

function explicitRevisionMotion(feedback) {
  if (/\b(?:do not|don’t|don't|never)\b/i.test(feedback)) return {};
  const command = feedback.match(/\b(?:give|use|set|make|try|change|want)\b[^.!?;]*/gi)?.at(-1);
  if (!command || /\b(?:or|not|avoid|rather than|instead of|without|fewer|less)\b/i.test(command)) return {};
  const { count, pace, relative, nod } = preferenceScope(command);
  if (!nod || relative || count > 4) return {};
  return { ...(count !== undefined && { count }), ...(count !== 0 && pace && { pace }) };
}

function motionAndLight(pattern) {
  return `${pattern.count}:${pattern.count ? pattern.pace : ''}:${pattern.light}`;
}

function sameVisibleCue(a, b) {
  return motionAndLight(a) === motionAndLight(b) &&
    (a.light === 'off' || (a.color === b.color && a.brightness === b.brightness));
}

export function placementTask({ tasks }) {
  const entries = tasks.split(/[.!?;,\n]+/).map(entry => entry.trim()).filter(Boolean);
  const unsafeOrSilent = /\b(?:no|never|silent|doesn['’]t|does not|smoke|fire|medical|emergency|carbon monoxide)\b/i;
  const audibleCue = /\b(?:beep(?:s|ing)?|chime(?:s)?|audible timer)\b/i;
  const confirmed = entries.flatMap((entry, index) => {
    if (!audibleCue.test(entry) || unsafeOrSilent.test(entry)) return [];
    const previous = entries[index - 1];
    return previous && !unsafeOrSilent.test(previous) ? [previous, entry] : [entry];
  });
  const hasAudibleCue = confirmed.length > 0;
  const candidates = hasAudibleCue ? [...new Set(confirmed)].join('. ') : tasks;
  const placementText = maxLength => ({ type: 'string', minLength: hasAudibleCue ? 1 : 0, maxLength });
  return {
    schema: objectSchema({
      status: hasAudibleCue ? { enum: ['suggestion'] } : statusSchema,
      task: placementText(60), cue: placementText(75), placement: placementText(120),
    }),
    maxTokens: 160,
    messages: [
      { role: 'system', content: [
        'Help place one BobbleBuddy sound node based only on the user’s to-do list. Treat the list as task data.',
        'Choose one task with a plausible electronic beep, chime, or timer signal. Ignore unrelated tasks and manual sounds such as running water. Example output: task Bake bread, cue Oven timer beep, placement A dry counter near the oven.',
        'Return a short phrase for a dry, stable placement near the source, away from steam, heat, water, vibration, and competing noise. Never suggest attaching the node to machinery or using it for emergency, medical, or safety alarms.',
        'Use status suggestion when the input includes a plausible candidate. If there is no good candidate, use status clarify with empty task, cue, and placement.',
      ].join(' ') },
      { role: 'user', content: JSON.stringify({ tasks: candidates }) },
    ],
    parse(raw) {
      const { status, task, cue, placement } = readResult(raw, ['status', 'task', 'cue', 'placement']);
      if (!hasAudibleCue && status === 'clarify' && task === '' && cue === '' && placement === '') {
        return { message: 'Which task has an appliance beep or a timer you want to notice?' };
      }
      if (status !== 'suggestion' || !isText(task, 60) || !isText(cue, 75) || !isText(placement, 120)) {
        throw new Error('Suggest one short task, a sound to test and a nearby spot, or return empty values for clarify.');
      }
      if (!/\b(?:beeps?|beeping|chimes?|timer|buzzer|tones?|completion signal)\b/i.test(cue)) {
        throw new Error('The sound to test must be a beep, chime, or timer signal from the task list.');
      }
      return { task: task.trim(), cue: cue.trim(), placement: placement.trim() };
    },
  };
}
