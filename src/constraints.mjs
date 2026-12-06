import { integer, MAX_CELLS } from './topology.mjs';

export class Limit extends Error {}
export class Contradiction extends Error {}

export function budget(options = {}) {
  const {
    maxWork = 800_000, maxMs = 1_500, maxTerms = 150_000, maxComponent = 256
  } = options;
  integer(maxWork, 1, 50_000_000, 'Work limit');
  integer(maxMs, 1, 120_000, 'Time limit');
  integer(maxTerms, 1, 2_000_000, 'Term limit');
  integer(maxComponent, 1, 512, 'Component limit');
  const start = performance.now();
  let work = 0;
  let poll = 0;
  return {
    maxTerms, maxComponent,
    tick(amount = 1) {
      work += amount;
      if (work > maxWork) throw new Limit('Work limit reached.');
      if (work >= poll) {
        poll = work + 128;
        if (options.signal?.aborted) throw new Limit('Analysis cancelled.');
        if (performance.now() - start > maxMs) throw new Limit('Time limit reached.');
      }
    },
    stats() { return { work, ms: performance.now() - start }; }
  };
}

export function normalize(problem) {
  const { visible, adjacency, total, excluded = [], trusted = [], prior = 'uniform' } = problem;
  if (!Array.isArray(visible) || !Array.isArray(adjacency) || visible.length !== adjacency.length) {
    throw new Error('Visible clues and adjacency must have the same size.');
  }
  const size = integer(visible.length, 1, MAX_CELLS, 'Problem size');
  integer(total, 0, size, 'Mine total');
  if (!['uniform', 'unsupported'].includes(prior)) throw new Error('Unknown placement prior.');
  if (!Array.isArray(excluded) || !Array.isArray(trusted) || excluded.length > size || trusted.length > size) {
    throw new Error('Invalid premise lists.');
  }
  for (let index = 0; index < size; index++) {
    const row = adjacency[index];
    if (!Array.isArray(row) || row.length > 48 || row.includes(index) || new Set(row).size !== row.length) {
      throw new Error('Invalid neighborhood.');
    }
    for (const id of row) integer(id, 0, size - 1, 'Neighbor ID');
    if (visible[index] !== null) integer(visible[index], 0, row.length, 'Clue');
  }
  for (let index = 0; index < size; index++) {
    if (adjacency[index].some(neighbor => !adjacency[neighbor].includes(index))) {
      throw new Error('Neighborhoods must be symmetric.');
    }
  }

  const fixed = new Int8Array(size).fill(-1);
  const reasons = new Array(size);
  const assign = (id, value, reason) => {
    if (fixed[id] === 1 - value) throw new Contradiction(`Conflicting premises at cell ${id}.`);
    if (fixed[id] === value) return false;
    fixed[id] = value;
    reasons[id] = reason;
    return true;
  };
  for (const id of excluded) assign(integer(id, 0, size - 1, 'Excluded ID'), 0, { type: 'exclusion' });
  for (let id = 0; id < size; id++) {
    if (visible[id] !== null) assign(id, 0, { type: 'visible' });
  }
  for (const entry of trusted) {
    if (!Array.isArray(entry) || entry.length !== 2) throw new Error('A trusted premise needs an ID and value.');
    assign(integer(entry[0], 0, size - 1, 'Premise ID'), integer(entry[1], 0, 1, 'Premise value'),
      { type: 'trusted' });
  }
  const rows = [];
  for (let id = 0; id < size; id++) {
    if (visible[id] !== null) {
      rows.push({ vars: [...adjacency[id]].sort((a, b) => a - b), target: visible[id], source: [id] });
    }
  }
  return { size, fixed, rows, assign, reasons, visible, total, prior };
}

function difference(outer, inner) {
  const remaining = [];
  let index = 0;
  for (const id of outer) {
    if (id === inner[index]) index++;
    else remaining.push(id);
  }
  return index === inner.length ? remaining : null;
}

export function reduce(model, meter) {
  const { fixed, assign, total, size } = model;
  let rows = model.rows;
  let unknown;
  let remaining;
  for (;;) {
    meter.tick(size);
    unknown = [];
    remaining = total;
    for (let id = 0; id < size; id++) {
      if (fixed[id] === -1) unknown.push(id);
      else remaining -= fixed[id];
    }
    if (remaining < 0 || remaining > unknown.length) throw new Contradiction('Mine budget conflicts with the premises.');
    let changed = false;
    if (unknown.length && (remaining === 0 || remaining === unknown.length)) {
      for (const id of unknown) changed = assign(id, Number(remaining > 0), { type: 'budget' }) || changed;
    }
    const distinct = new Map();
    for (const row of rows) {
      meter.tick(row.vars.length + 1);
      const vars = [];
      let target = row.target;
      for (const id of row.vars) {
        if (fixed[id] === -1) vars.push(id);
        else target -= fixed[id];
      }
      if (target < 0 || target > vars.length) throw new Contradiction('A clue has no feasible assignment.');
      if (!vars.length) continue;
      if (target === 0 || target === vars.length) {
        for (const id of vars) {
          changed = assign(id, Number(target > 0), { type: 'clue', clues: row.source }) || changed;
        }
        continue;
      }
      const key = vars.join(',');
      if (distinct.has(key) && distinct.get(key).target !== target) {
        throw new Contradiction('Equal frontiers require different mine counts.');
      }
      distinct.set(key, { vars, target, source: row.source });
    }
    rows = [...distinct.values()];
    if (changed) continue;

    // Each strict superset must appear in the posting list for the first variable.
    const byCell = new Map();
    for (const row of rows) {
      for (const id of row.vars) {
        if (!byCell.has(id)) byCell.set(id, []);
        byCell.get(id).push(row);
      }
    }
    const additions = [];
    for (const inner of rows) {
      for (const outer of byCell.get(inner.vars[0])) {
        meter.tick();
        if (outer.vars.length <= inner.vars.length) continue;
        meter.tick(outer.vars.length);
        const vars = difference(outer.vars, inner.vars);
        if (!vars) continue;
        const target = outer.target - inner.target;
        if (target < 0 || target > vars.length) throw new Contradiction('Nested clue sums conflict.');
        const source = [...new Set([...outer.source, ...inner.source])].sort((a, b) => a - b);
        if (target === 0 || target === vars.length) {
          for (const id of vars) changed = assign(id, Number(target > 0), { type: 'subset', clues: source }) || changed;
        } else {
          const key = vars.join(',');
          if (distinct.has(key) && distinct.get(key).target !== target) {
            throw new Contradiction('Derived frontiers require different sums.');
          }
          if (!distinct.has(key)) {
            if (distinct.size >= meter.maxTerms) throw new Limit('Derived row limit reached.');
            const row = { vars, target, source };
            distinct.set(key, row);
            additions.push(row);
          }
        }
      }
    }
    if (!changed && !additions.length) return { rows, byCell, remaining, unknown };
    rows.push(...additions);
  }
}

export function partition({ rows, byCell, unknown }, meter) {
  const components = [];
  const off = unknown.filter(id => !byCell.has(id));
  const visited = new Set();
  for (const first of rows) {
    if (visited.has(first)) continue;
    const componentRows = [first];
    const vars = new Set();
    visited.add(first);
    for (let index = 0; index < componentRows.length; index++) {
      for (const id of componentRows[index].vars) {
        if (vars.has(id)) continue;
        vars.add(id);
        for (const linked of byCell.get(id)) {
          meter.tick();
          if (visited.has(linked)) continue;
          visited.add(linked);
          componentRows.push(linked);
        }
      }
    }
    components.push({ vars: [...vars].sort((a, b) => a - b), rows: componentRows });
  }
  return { components, off };
}
