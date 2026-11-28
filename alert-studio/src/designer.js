import { COLORS, EVENTS, LIGHTS, PACES } from './alerts.js';

const otherColors = /\b(?:red|yellow|orange|purple|violet|lavender|pink|magenta|white|amber)\b/gi;

export function colorRequestError(preference) {
  const text = preference.toLowerCase();
  for (const match of text.matchAll(otherColors)) {
    const before = text.slice(0, match.index).split(/[,.!?;]|\band\b|\bbut\b/).at(-1);
    const after = text.slice(match.index + match[0].length);
    // Allow users to name a color they want removed or explicitly avoided.
    if (/\b(?:no|avoid|without|instead of|rather than|not|remove|disable)\s+(?:the\s+)?$/.test(before)) continue;
    if (/^\s+(?:light\s+)?(?:to|with)\s+(?:blue|green|cyan)\b/.test(after) ||
        /\b(?:differentiate|tell|distinguish)\b[^;,.!?]*$/.test(before)) continue;
    const describesAnotherObject = /^\s+(?:parcel|package|box|door|timer|bag)\b/.test(after);
    if (!describesAnotherObject && (
      /^\s+(?:lights?|leds?|glow|flashes?|colou?r)\b/.test(after) ||
      /\b(?:use|prefer|want|choose|switch|set|change|make|turn|show|need|colou?r|more|to)\b/.test(before) ||
      /^\s*(?:for\b|[?!.]?$)/.test(after)
    )) return 'Choose blue, green, or cyan (blue + green).';
  }
  return null;
}

const allowed = {
  count: value => Number.isInteger(value) && value >= 0 && value <= 4,
  pace: value => typeof value === 'string' && Object.hasOwn(PACES, value),
  light: value => typeof value === 'string' && Object.hasOwn(LIGHTS, value),
  color: value => typeof value === 'string' && Object.hasOwn(COLORS, value),
  brightness: value => ['soft', 'normal', 'bright'].includes(value),
};

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const patternSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    count: { type: 'integer', enum: [0, 1, 2, 3, 4] },
    pace: { enum: Object.keys(PACES) },
    light: { enum: Object.keys(LIGHTS) },
    color: { enum: Object.keys(COLORS) },
    brightness: { enum: ['soft', 'normal', 'bright'] },
  },
};

export const designSchema = {
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries(EVENTS.map(({ id }) => [id, patternSchema])),
};

const namedEvents = {
  door: /\b(?:door(?:bell)?|visitors?|knocks?)\b/i,
  parcel: /\b(?:parcels?|packages?|deliver(?:y|ies|ed)|drop[- ]?off)\b/i,
  timer: /\b(?:timers?|appliances?|alarms?)\b/i,
};

const directBlinkRequest = new RegExp([
  /^(?:(?:please\s+|(?:can|could)\s+you\s+)?(?:make|set)\s+|i\s+want\s+|(?:can|could)\s+)/.source,
  /(?:the\s+)?(?:door(?:bell)?|visitor|knock|parcel|package|timer|appliance)(?:\s+(?:alert|lights?|led))?/.source,
  /(?:\s+to)?(?:\s+be)?\s+(blue|green|cyan)\s+(?:and\s+)?/.source,
  /(?:slow(?:ly)?\s+)?(?:blink(?:s|ing)?|puls(?:e|es|ing))(?:\s+slowly)?(?:\s+lights?)?[.!?]?$/.source,
].join(''), 'i');

export function preferenceScope(preference) {
  const named = EVENTS.map(({ id }) => id).filter(id => namedEvents[id].test(preference));
  const all = /\b(?:all|every|each)\s+(?:three\s+)?(?:alerts?|patterns?|events?)\b/i.test(preference);
  const ids = all || !named.length ? EVENTS.map(({ id }) => id) : named;
  const paceMatches = [
    ['quick', /\b(?:quick(?:er|ly)?|fast(?:er|est)?|speed\s+up)\b/i],
    ['gentle', /\b(?:slower|more\s+slowly|gentl(?:e|er|y)|slow\s+down)\b/i],
    ['regular', /\b(?:regular\s+(?:nods?|pace|speed)|normal\s+(?:pace|speed))\b/i],
  ].filter(([, expression]) => expression.test(preference));
  const nod = /\b(?:nod(?:s|ding)?|bobbl(?:e|es|ing)|motion|movement)\b/i.test(preference);
  const lightWords = /\b(?:lights?|leds?|flash(?:es|ing)?|puls(?:e|es|ing)|blink(?:s|ing)?|glow)\b/i.test(preference);
  const pace = paceMatches.length === 1 && (nod || !lightWords) ? paceMatches[0][0] : undefined;
  const quantity = preference.match(/\b([0-9]+|zero|one|two|three|four)\s+(?:more\s+)?(?:(?:quick|fast|gentle|slow|regular)\s+)?(?:nods?|bobbles?)\b/i);
  const wordCounts = { zero: 0, one: 1, two: 2, three: 3, four: 4 };
  const count = quantity ? (wordCounts[quantity[1].toLowerCase()] ?? Number(quantity[1])) :
    /\b(?:no\s+(?:nods?|motion|movement)|keep (?:the )?head still)\b/i.test(preference) ? 0 : undefined;
  const relative = /\b(?:more|extra|another)\s+(?:(?:quick|fast|gentle|slow|regular)\s+)?nods\b/i.test(preference) ||
    /\b(?:one|[1-4])\s+more\s+nods?\b/i.test(preference);
  const fields = new Set();
  if (pace || (nod && count === undefined)) fields.add('pace');
  if (count !== undefined || relative || nod) fields.add('count');
  if (/\b(?:bright(?:er|ness)?|dim(?:mer)?|soft light|less light)\b/i.test(preference)) fields.add('brightness');
  if (/\b(?:blue|green|cyan|teal|colou?r)\b/i.test(preference)) fields.add('color');
  if (lightWords && (fields.size === 0 || /\b(?:steady|pulse|pulsing|flash(?:es|ing)?|blink(?:s|ing)?|off|turn on)\b/i.test(preference))) {
    fields.add('light');
  }
  const blink = named.length === 1 ? preference.trim().match(directBlinkRequest) : null;
  const directBlink = blink ? { id: named[0], color: blink[1].toLowerCase() } : null;
  return { ids, fields, pace, count, relative, nod, namedCount: named.length, directBlink };
}

export function scopedDesignSchema(scope) {
  if (!scope) return designSchema;
  const properties = Object.fromEntries(Object.entries(patternSchema.properties)
    .filter(([name]) => !scope.fields.size || scope.fields.has(name)));
  return { ...designSchema, properties: Object.fromEntries(scope.ids.map(id => [
    id, { ...patternSchema, properties },
  ])) };
}

export function explicitMotionDesign(preference, current, scope) {
  if ((!scope.pace && scope.count === undefined && !scope.relative) ||
      scope.fields.size === 0 || [...scope.fields].some(key => key !== 'count' && key !== 'pace') ||
      scope.namedCount > 1 || /\b(?:and|but|or|except|then|not|avoid)\b|[;\n]/i.test(preference)) return null;
  const changes = {};
  for (const id of scope.ids) {
    const edit = {};
    if (scope.pace) edit.pace = scope.pace;
    if (scope.count !== undefined || scope.relative) {
      const requested = scope.relative ? current[id].count + (scope.count ?? 1) : scope.count;
      if (scope.count !== undefined && scope.count > 4) throw new Error('Choose between zero and four nods.');
      edit.count = Math.min(4, requested);
    } else if (scope.nod && scope.ids.length === 1 && current[id].count === 0) {
      edit.count = 1;
    }
    changes[id] = edit;
  }
  return parseDesign(JSON.stringify(changes), current, scope);
}

export function makeMessages(preference, retry = false) {
  return [{
    role: 'user',
    content: `Implement this device setting as JSON. ${preference}\nCyan means both LEDs on together and is the closest available color to teal. Blinking, flashing, or pulsing uses light: "slow". If a request specifies both a color and a blink, include both color and light.\n${retry ?
      'Use door for a visitor, parcel for a package delivery, and timer for an appliance. A dim light has soft brightness. No blinking means steady. Include only explicitly requested changes. Use {} for unrelated requests.' :
      'Return only requested changes. Use door for visitors, parcel for deliveries, and timer for appliances. If unrelated, return {}.'}`,
  }];
}

export function parseDesign(text, current, scope) {
  const trimmed = text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  const changes = JSON.parse(trimmed);
  if (!isObject(changes)) throw new Error('Expected a settings object.');

  const eventIds = EVENTS.map(event => event.id);
  const patterns = { ...current };
  for (const [id, fields] of Object.entries(changes)) {
    if (!eventIds.includes(id) || !isObject(fields)) throw new Error('Unknown alert in the generated settings.');
    if (scope && !scope.ids.includes(id)) continue;
    const entries = Object.entries(fields).filter(([key]) => !scope?.fields.size || scope.fields.has(key));
    for (const [key, value] of entries) {
      if (!Object.hasOwn(allowed, key) || !allowed[key](value)) throw new Error('Unsupported generated setting.');
    }
    const pattern = { ...current[id], ...Object.fromEntries(entries) };
    if (pattern.count === 0 && pattern.light === 'off') throw new Error('Every alert needs a visual cue.');
    patterns[id] = pattern;
  }

  if (scope?.directBlink) {
    const { id, color } = scope.directBlink;
    patterns[id] = { ...patterns[id], color, light: 'slow' };
  }

  const changedEvents = EVENTS.filter(({ id }) =>
    Object.keys(allowed).some(key => patterns[id][key] !== current[id][key]));
  return { patterns, changedEvents };
}

export function validateCurrentPatterns(patterns) {
  if (!isObject(patterns) || Object.keys(patterns).length !== EVENTS.length) return false;
  return EVENTS.every(({ id }) => {
    const pattern = patterns[id];
    return isObject(pattern) && Object.keys(pattern).length === Object.keys(allowed).length &&
      Object.entries(allowed).every(([key, valid]) => valid(pattern[key])) &&
      (pattern.count > 0 || pattern.light !== 'off');
  });
}
