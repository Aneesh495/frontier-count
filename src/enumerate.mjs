import { Limit } from './constraints.mjs';

export function enumerate(component, cap, meter) {
  const { vars, rows } = component;
  if (vars.length > meter.maxComponent) throw new Limit('Component exceeds the variable limit.');
  const index = new Map(vars.map((id, local) => [id, local]));
  const equations = rows.map(row => ({ ids: row.vars.map(id => index.get(id)), target: row.target }));
  const mentions = vars.map(() => []);
  for (let r = 0; r < equations.length; r++) {
    for (const id of equations[r].ids) mentions[id].push(r);
  }
  const order = vars.map((_, id) => id).sort((a, b) => mentions[b].length - mentions[a].length || a - b);
  const open = equations.map(row => row.ids.length);
  const need = equations.map(row => row.target);
  const values = new Int8Array(vars.length).fill(-1);
  const assignment = [];
  const polynomial = new Map();
  const perCell = vars.map(() => new Map());
  let mines = 0;
  let branches = 0;

  function assign(id, value, pending) {
    if (values[id] >= 0) return values[id] === value;
    assignment.push(id);
    values[id] = value;
    mines += value;
    for (const row of mentions[id]) {
      open[row]--;
      need[row] -= value;
      pending.push(row);
    }
    return mines <= cap;
  }

  function undo(mark) {
    while (assignment.length > mark) {
      const id = assignment.pop();
      const value = values[id];
      values[id] = -1;
      mines -= value;
      for (const row of mentions[id]) {
        open[row]++;
        need[row] += value;
      }
    }
  }

  function choose(id, value) {
    const pending = [];
    if (!assign(id, value, pending)) return false;
    for (let cursor = 0; cursor < pending.length; cursor++) {
      meter.tick();
      const row = pending[cursor];
      if (need[row] < 0 || need[row] > open[row]) return false;
      if (open[row] && (need[row] === 0 || need[row] === open[row])) {
        const forced = Number(need[row] > 0);
        for (const next of equations[row].ids) {
          if (values[next] === -1 && !assign(next, forced, pending)) return false;
        }
      }
    }
    return true;
  }

  function visit() {
    meter.tick();
    const next = order.find(id => values[id] === -1);
    if (next === undefined) {
      meter.tick(vars.length);
      polynomial.set(mines, (polynomial.get(mines) ?? 0n) + 1n);
      for (let index = 0; index < values.length; index++) {
        if (values[index]) {
          const poly = perCell[index];
          poly.set(mines, (poly.get(mines) ?? 0n) + 1n);
        }
      }
      return;
    }
    const mark = assignment.length;
    branches++;
    for (const value of [0, 1]) {
      if (choose(next, value)) visit();
      undo(mark);
    }
  }
  // Bound worst-case marginal table growth before allotting the arrays.
  if (vars.length * (Math.min(cap, vars.length) + 1) > meter.maxTerms) {
    throw new Limit('Component marginal table exceeds the term limit.');
  }
  visit();
  return { polynomial, perCell, method: 'propagating enumeration', branches };
}
