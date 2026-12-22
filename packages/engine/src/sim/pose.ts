/**
 * What a character is doing with its body. The simulation picks a pose; a rig
 * (see the rig files in packs/default/characters) draws it.
 */

export const POSES = [
  'stand',
  'walk',
  'sit',
  'type',
  'read',
  'search',
  'think',
  'point',
  'raise',
  'wave',
  'sleep',
  'facepalm',
  'cheer',
  'draw',
  'drink',
  'startled',
  'zap',
  'squeeze',
  'flip',
  'reach',
  'picket',
] as const;
export type Pose = (typeof POSES)[number];

export type Facing = 'down' | 'up' | 'left' | 'right';

export interface PoseState {
  pose: Pose;
  frame: number;
  facing: Facing;
  /** Seated characters are tucked behind their desk, legs hidden. */
  seated: boolean;
  /** Sunglasses, for agents running with no guard rails. */
  shades: boolean;
  fast: boolean;
  flushed: boolean;
  party: boolean;
  /** After failing too many times in a row. */
  dunce: boolean;
}

/**
 * What a rig draws when it has no drawing of its own for a pose. Every chain
 * ends at `stand`, the one pose a rig must have, so a simple rig can start
 * with half a dozen poses and still take part in everything.
 */
export const POSE_FALLBACK: Record<Pose, Pose | null> = {
  stand: null,
  walk: 'stand',
  sit: 'stand',
  type: 'sit',
  read: 'sit',
  search: 'read',
  think: 'sit',
  point: 'stand',
  raise: 'stand',
  wave: 'raise',
  sleep: 'sit',
  facepalm: 'sit',
  cheer: 'raise',
  draw: 'point',
  drink: 'stand',
  startled: 'stand',
  zap: 'startled',
  squeeze: 'sit',
  flip: 'raise',
  reach: 'point',
  picket: 'raise',
};

export function resolvePose(pose: Pose, known: ReadonlySet<Pose>): Pose {
  let p: Pose | null = pose;
  while (p !== null && !known.has(p)) p = POSE_FALLBACK[p];
  return p ?? 'stand';
}

/**
 * Every rig draws inside the same box, feet at (0,0): about 25 pixels tall
 * standing and 23 seated, eyes 18 above the feet. The simulation relies on
 * these to hang bubbles, hats and tomatoes in the right place.
 */
export const BODY = {
  tall: (seated: boolean) => (seated ? 23 : 25),
  head: (seated: boolean) => (seated ? 20 : 21),
  eyes: (seated: boolean) => (seated ? 17 : 18),
};
