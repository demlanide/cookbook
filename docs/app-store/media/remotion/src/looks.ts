// The colours of the ten pictures; the video uses the same ones.
export const C = { cream: '#E7E1D5', paper: '#F6F3EC', clay: '#9C4126', tan: '#C98F6B', sage: '#8E9A7E', ink: '#141211', white: '#fff' };

type Look = { bg: string; ink: string; accent: string; sub: string };
const ON_LIGHT: Look = { bg: C.cream, ink: C.ink, accent: C.clay, sub: '#5b544b' };
const ON_CLAY: Look = { bg: C.clay, ink: C.white, accent: '#F3D9C4', sub: '#F0DCCF' };
const ON_PAPER: Look = { ...ON_LIGHT, bg: C.paper };
export const LOOKS: Look[] = [
  ON_LIGHT,
  ON_CLAY,
  { bg: '#DDB597', ink: C.ink, accent: '#7E2F18', sub: '#4a3226' },
  { bg: C.ink, ink: C.white, accent: '#E2B08E', sub: '#BDB5AA' },
  ON_PAPER,
  { bg: C.sage, ink: C.ink, accent: C.white, sub: '#23281d' },
  ON_LIGHT,
  ON_PAPER,
  ON_CLAY,
  ON_LIGHT,
];
