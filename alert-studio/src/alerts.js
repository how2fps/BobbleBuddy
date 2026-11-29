export const EVENTS = [
  { id: 'door', name: 'Visitor at the door', description: 'Someone is waiting at the door.', tone: 'violet' },
  { id: 'parcel', name: 'Parcel delivered', description: 'A package was left outside.', tone: 'peach' },
  { id: 'timer', name: 'Timer finished', description: 'A timer or appliance needs attention.', tone: 'mint' },
];

export const COLORS = {
  blue: { label: 'Blue', hex: '#7cb2ff' },
  green: { label: 'Green', hex: '#60eac1' },
  cyan: { label: 'Cyan (blue + green)', hex: '#73e4ff' },
};
const legacyColors = { violet: 'blue', amber: 'blue', mint: 'green', white: 'cyan' };

export const LIGHTS = { steady: 'Steady light', slow: 'Slow pulse', off: 'Light off' };
export const PACES = { gentle: 'Gentle', regular: 'Regular', quick: 'Quick' };

export const DEFAULT_PATTERNS = {
  door: { count: 2, pace: 'regular', light: 'steady', color: 'blue', brightness: 'normal' },
  parcel: { count: 0, pace: 'gentle', light: 'slow', color: 'blue', brightness: 'normal' },
  timer: { count: 3, pace: 'quick', light: 'slow', color: 'green', brightness: 'normal' },
};

export function motionLabel(pattern) {
  return pattern.count ? `${pattern.count} ${pattern.pace === 'regular' ? '' : pattern.pace + ' '}nod${pattern.count > 1 ? 's' : ''}` : 'Head still';
}

export const paceMs = { gentle: 910, regular: 590, quick: 420 };

export function previewDuration(pattern) {
  return Math.max(pattern.count * paceMs[pattern.pace] + 360, pattern.light === 'slow' ? 3150 : 2200);
}

const storageKey = 'bobble-buddy-patterns-v1';

export function readPatterns() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && EVENTS.every(({ id }) => {
      const p = saved[id];
      return p && Number.isInteger(p.count) && p.count >= 0 && p.count <= 4 &&
        (p.count > 0 || p.light !== 'off') &&
        Object.hasOwn(PACES, p.pace) && Object.hasOwn(LIGHTS, p.light) &&
        (Object.hasOwn(COLORS, p.color) || Object.hasOwn(legacyColors, p.color)) &&
        ['soft', 'normal', 'bright'].includes(p.brightness);
    })) return Object.fromEntries(EVENTS.map(({ id }) => {
      const pattern = saved[id];
      return [id, { ...pattern, color: legacyColors[pattern.color] ?? pattern.color }];
    }));
  } catch { /* The simulator also works when storage is unavailable. */ }
  return DEFAULT_PATTERNS;
}

export function savePatterns(patterns) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(patterns));
  } catch { /* Keep changes available in this tab. */ }
}
