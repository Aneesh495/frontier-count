import { integer, MAX_CELLS } from "./topology.mjs";

export function digest(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function random(seed) {
  let state = Number.parseInt(digest(seed), 16) >>> 0;
  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  }
  return {
    next,
    below(n) {
      if (!Number.isInteger(n) || n < 1 || n > 0x100000000) throw new Error('Invalid random bound.');
      const ceiling = 0x100000000 - (0x100000000 % n);
      let draw;
      do draw = next(); while (draw >= ceiling);
      return draw % n;
    }
  };
}

export function excludedCells(size, excluded) {
  integer(size, 0, MAX_CELLS, 'Layout size');
  if (!Array.isArray(excluded)) throw new Error('Excluded cells must be an array.');
  const blocked = new Set();
  for (const id of excluded) {
    integer(id, 0, size - 1, 'Excluded cell');
    if (blocked.has(id)) throw new Error('Excluded cells must be unique.');
    blocked.add(id);
  }
  return blocked;
}

export function deal(size, total, excluded, rng) {
  integer(size, 0, MAX_CELLS, 'Layout size');
  integer(total, 0, size, 'Mine total');
  const blocked = excludedCells(size, excluded);
  const pool = Array.from({ length: size }, (_, id) => id).filter(id => !blocked.has(id));
  if (total > pool.length) throw new Error('This click excludes too many cells for the requested mine total.');
  for (let index = 0; index < total; index++) {
    const selected = index + rng.below(pool.length - index);
    [pool[index], pool[selected]] = [pool[selected], pool[index]];
  }
  return pool.slice(0, total).sort((a, b) => a - b);
}
