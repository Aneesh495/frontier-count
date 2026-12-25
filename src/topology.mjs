export const MAX_CELLS = 40_000;
const CARDINAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const RECT = [...CARDINAL, [1, 1], [-1, 1], [1, -1], [-1, -1]];
const HEX = [...CARDINAL, [1, -1], [-1, 1]];

export function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

export function makeTopology(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('A topology object is required.');
  const { kind } = spec;
  if (kind === 'graph') return makeGraph(spec);
  if (kind !== 'rect' && kind !== 'hex') throw new Error('Choose rect, hex or graph.');
  const width = integer(spec.width, 1, 256, 'Width');
  const height = integer(spec.height, 1, 256, 'Height');
  integer(width * height, 1, MAX_CELLS, 'Grid slots');
  const mask = spec.mask ?? [];
  if (!Array.isArray(mask) || mask.length > width * height) throw new Error('Invalid mask.');
  const holes = new Set(Array.from(mask, slot => integer(slot, 0, width * height - 1, 'Masked slot')));
  if (holes.size !== mask.length) throw new Error('Mask contains a duplicate slot.');
  const wrap = spec.wrap ?? [false, false];
  if (!Array.isArray(wrap) || wrap.length !== 2 || Array.from(wrap).some(axis => typeof axis !== 'boolean')) {
    throw new Error('Wrap must be a pair of booleans.');
  }

  const slots = new Int32Array(width * height).fill(-1);
  const cells = [];
  for (let slot = 0; slot < slots.length; slot++) {
    if (holes.has(slot)) continue;
    const id = cells.length;
    slots[slot] = id;
    cells.push({ id, x: slot % width, y: Math.floor(slot / width), slot });
  }
  if (!cells.length) throw new Error('The mask must leave at least one eligible cell.');
  const adjacency = cells.map(({ x, y, id }) => {
    const neighbors = new Set();
    for (const [dx, dy] of kind === 'rect' ? RECT : HEX) {
      const cx = wrap[0] ? (x + dx + width) % width : x + dx;
      const cy = wrap[1] ? (y + dy + height) % height : y + dy;
      if (cx < 0 || cx >= width || cy < 0 || cy >= height) continue;
      const target = slots[cy * width + cx];
      if (target >= 0 && target !== id) neighbors.add(target);
    }
    return [...neighbors].sort((a, b) => a - b);
  });
  return {
    kind, width, height, size: cells.length, cells, slots, adjacency,
    spec: { kind, width, height, wrap: [...wrap], mask: [...holes].sort((a, b) => a - b) }
  };
}

function makeGraph(spec) {
  const size = integer(spec.size, 1, MAX_CELLS, 'Graph size');
  const edges = spec.edges;
  if (!Array.isArray(edges) || edges.length > Math.min(320_000, size * 24)) {
    throw new Error('Supply a bounded array of graph edges.');
  }
  const adjacency = Array.from({ length: size }, () => []);
  const keys = new Set();
  const normalized = Array.from(edges, edge => {
    if (!Array.isArray(edge) || edge.length !== 2) throw new Error('An edge needs two IDs.');
    const [a, b] = Array.from(edge, id => integer(id, 0, size - 1, 'Edge endpoint')).sort((a, b) => a - b);
    const key = a * size + b;
    if (a === b || keys.has(key)) throw new Error('Graph edges must be simple and unique.');
    keys.add(key);
    adjacency[a].push(b);
    adjacency[b].push(a);
    if (adjacency[a].length > 48 || adjacency[b].length > 48) throw new Error('Maximum graph degree is 48.');
    return [a, b];
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const width = Math.ceil(Math.sqrt(size));
  const height = Math.ceil(size / width);
  const cells = Array.from({ length: size }, (_, id) => ({
    id, x: id % width, y: Math.floor(id / width), slot: id
  }));
  return {
    kind: 'graph', size, width, height, cells,
    slots: Int32Array.from(cells, cell => cell.id),
    adjacency: adjacency.map(row => row.sort((a, b) => a - b)),
    spec: { kind: 'graph', size, edges: normalized }
  };
}

export function exclusion(topology, profile, first) {
  if (profile === 'none' || first === null) return [];
  integer(first, 0, topology.size - 1, 'First click');
  if (profile === 'cell') return [first];
  if (profile === 'halo') return [first, ...topology.adjacency[first]].sort((a, b) => a - b);
  throw new Error('Unknown first-click profile.');
}
