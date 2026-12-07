// Shared look of the travel map, so the flat map and the globe match exactly
// while one rolls into the other.

// Colour for visited places. Pick one of the keys below for VISITED_COLOR.
const VISITED = {
  cyan: { fill: '#3ee0ff', edge: '#b3f5ff', hover: '#8eedff', glow: 'rgba(62, 224, 255, 0.35)', badge: '#ff6b81' },
  coral: { fill: '#ff7a8a', edge: '#ffc7cd', hover: '#ffa3ae', glow: 'rgba(255, 122, 138, 0.35)', badge: '#3ee0ff' },
  mint: { fill: '#4ff0b0', edge: '#bfffe4', hover: '#8ff7cf', glow: 'rgba(79, 240, 176, 0.35)', badge: '#ff6b81' },
  gold: { fill: '#f5c35b', edge: '#ffe2a3', hover: '#ffdc8f', glow: 'rgba(255, 196, 87, 0.35)', badge: '#ef6f6c' },
};
export const VISITED_COLOR = 'cyan';
const v = VISITED[VISITED_COLOR];

export const NIGHT = {
  skyInner: '#0b1733',
  skyOuter: '#03070f',
  seaLight: '#0d2242',
  seaDark: '#050d1c',
  grid: 'rgba(125, 180, 255, 0.07)',
  land: '#2b3e62',
  landHover: '#3b5582',
  edge: '#4a6594',
  border: '#7f9ccc',
  visited: v.fill,
  visitedEdge: v.edge,
  visitedHover: v.hover,
  glow: v.glow,
  badge: v.badge,
  rim: 'rgba(103, 232, 249, 0.55)',
  atmosphere: 'rgba(56, 189, 248, 0.45)',
};

// A fixed star field in map units (seeded, so it is identical on every render).
export const makeStars = (width, height, count = 140) => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: count }, () => ({
    x: rand() * width,
    y: rand() * height,
    r: rand() * 0.9 + 0.2,
    a: rand() * 0.6 + 0.2,
  }));
};
