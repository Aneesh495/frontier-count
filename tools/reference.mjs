import { fits } from '../src/oracle.mjs';

export function referencePolicy(problem) {
  const { visible, adjacency, total } = problem;
  if (visible.length > 12) throw new Error('Reference policy supports at most twelve cells.');
  const size = visible.length;
  const model = [];
  for (let bits = 0; bits < 2 ** size; bits++) {
    const mines = Array.from({ length: size }, (_, id) => (bits >> id) & 1);
    if (!fits(problem, mines)) continue;
    const clues = adjacency.map(row => row.filter(id => mines[id]).length);
    model.push({ mines, clues });
  }
  const cache = new Map();
  function reveal(layout, view, id) {
    const next = view.slice();
    const queue = [id];
    while (queue.length) {
      const cell = queue.shift();
      if (next[cell] !== null) continue;
      next[cell] = layout.clues[cell];
      if (!next[cell]) queue.push(...adjacency[cell]);
    }
    return next;
  }
  function actionValue(view, worlds, id) {
    const distributions = new Map();
    for (const layout of worlds) {
      if (layout.mines[id]) continue;
      const next = reveal(layout, view, id);
      const key = JSON.stringify(next);
      if (!distributions.has(key)) distributions.set(key, { next, worlds: [] });
      distributions.get(key).worlds.push(layout);
    }
    let value = 0;
    for (const branch of distributions.values()) value += best(branch.next, branch.worlds);
    return value;
  }
  function best(view, worlds) {
    if (view.filter(value => value === null).length === total) return worlds.length;
    const key = JSON.stringify(view);
    if (cache.has(key)) return cache.get(key);
    let value = 0;
    for (let id = 0; id < size; id++) {
      if (view[id] === null) value = Math.max(value, actionValue(view, worlds, id));
    }
    cache.set(key, value);
    return value;
  }
  const actions = visible.map((value, id) => value === null ? actionValue(visible, model, id) : null);
  return { worlds: model.length, wins: Math.max(0, ...actions), actions };
}
