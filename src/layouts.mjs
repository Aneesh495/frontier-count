import { deal, excludedCells, random } from './random.mjs';
import { integer } from './topology.mjs';

export const FALLBACK_LAYOUTS = 2_048;

// Stop counting as soon as the fixed-size placement space exceeds the declared limit.
function boundedChoose(size, total, cap) {
  const k = Math.min(total, size - total);
  let layouts = 1n;
  for (let i = 1; i <= k; i++) {
    layouts = layouts * BigInt(size - k + i) / BigInt(i);
    if (layouts > BigInt(cap)) return null;
  }
  return Number(layouts);
}

export function fallbackSpace(model, excluded, limit = FALLBACK_LAYOUTS) {
  integer(limit, 0, FALLBACK_LAYOUTS, 'Fallback layout cap');
  if (!limit || model.topology.size > 24) return null;
  const blocked = excludedCells(model.topology.size, excluded);
  const size = model.topology.size - blocked.size;
  if (!Number.isInteger(model.total) || model.total < 0 || model.total > size) return null;
  const layouts = boundedChoose(size, model.total, limit);
  if (layouts === null) return null;

  const eligible = model.topology.cells.filter(({ id }) => !blocked.has(id)).map(({ id }) => id);
  const rng = random(JSON.stringify([model.seed, 'certified-fallback-v1']));
  // Shuffle the eligible IDs before traversing combinations in a fixed order.
  for (let i = eligible.length - 1; i > 0; i--) {
    const j = rng.below(i + 1);
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }

  function* candidates() {
    const mines = [];
    function* visit(start, left) {
      if (left === 0) {
        yield mines.slice().sort((a, b) => a - b);
        return;
      }
      for (let i = start; i <= eligible.length - left; i++) {
        mines.push(eligible[i]);
        yield* visit(i + 1, left - 1);
        mines.pop();
      }
    }
    yield* visit(0, model.total);
  }
  return { layouts, candidates };
}

export function seededCandidate(model, excluded, index) {
  return deal(model.topology.size, model.total, excluded,
    random(JSON.stringify([model.seed, 'certified-v1', index])));
}

export function certifiedCandidate(model, excluded, certificate) {
  const attempts = integer(certificate?.attempts, 1, 2_000, 'Certificate attempts');
  if (certificate.fallback == null) return seededCandidate(model, excluded, attempts - 1);
  if (typeof certificate.fallback !== 'object' || Array.isArray(certificate.fallback)) {
    throw new Error('Invalid fallback candidate identity.');
  }
  const { version, layouts, visited } = certificate.fallback;
  const space = fallbackSpace(model, excluded);
  if (version !== 1 || layouts !== space?.layouts ||
      !Number.isInteger(visited) || visited < 1 || visited > layouts) {
    throw new Error('Invalid fallback candidate identity.');
  }
  let index = 0;
  for (const mines of space.candidates()) {
    if (++index === visited) return mines;
  }
  throw new Error('Fallback candidate index is outside its placement space.');
}
