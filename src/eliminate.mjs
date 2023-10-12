import { add, convolve } from './polynomial.mjs';
import { Limit } from './constraints.mjs';

export function minDegreeOrder({ vars, rows }, maxWidth, meter) {
  const graph = new Map(vars.map(id => [id, new Set()]));
  for (const row of rows) {
    for (const a of row.vars) for (const b of row.vars) if (a !== b) graph.get(a).add(b);
  }
  const order = [];
  let width = 0;
  while (graph.size) {
    meter.tick(graph.size);
    let best = null;
    for (const [id, neighbors] of graph) {
      if (best === null || neighbors.size < graph.get(best).size) best = id;
    }
    const neighbors = graph.get(best);
    width = Math.max(width, neighbors.size);
    if (width > maxWidth) return null;
    for (const a of neighbors) {
      graph.get(a).delete(best);
      for (const b of neighbors) if (a !== b) graph.get(a).add(b);
    }
    graph.delete(best);
    order.push(best);
  }
  return { order, width };
}

const ONE = new Map([[0, 1n]]);

export function eliminate(component, plan, cap, meter) {
  if (component.vars.length * (Math.min(cap, component.vars.length) + 1) > meter.maxTerms) {
    throw new Limit('Elimination marginal table exceeds the term limit.');
  }
  let storedTerms = 0;
  for (const { vars } of component.rows) {
    storedTerms += 2 ** vars.length;
    if (storedTerms > meter.maxTerms) throw new Limit('Initial factor tables exceed the term limit.');
  }
  const facts = component.rows.map(({ vars, target }) => {
    const table = new Array(2 ** vars.length).fill(null);
    for (let mask = 0; mask < table.length; mask++) {
      meter.tick();
      let bits = mask;
      let count = 0;
      while (bits) {
        bits &= bits - 1;
        count++;
      }
      if (count === target) table[mask] = ONE;
    }
    return { vars, table };
  });

  function compute(pin) {
    let factors = facts.slice();
    let stored = storedTerms;
    for (const id of plan.order) {
      const local = factors.filter(factor => factor.vars.includes(id));
      factors = factors.filter(factor => !factor.vars.includes(id));
      for (const factor of local) stored -= factor.terms ?? factor.table.length;
      const vars = [...new Set(local.flatMap(factor => factor.vars))].filter(cell => cell !== id);
      const projections = local.map(factor => factor.vars.map(cell => cell === id ? -1 : vars.indexOf(cell)));
      const table = new Array(2 ** vars.length).fill(null);
      let terms = 0;
      for (let mask = 0; mask < table.length; mask++) {
        const output = new Map();
        for (let value = Number(pin === id); value < 2; value++) {
          let product = ONE;
          for (let index = 0; index < local.length; index++) {
            meter.tick();
            const offset = projections[index].reduce((key, source, bit) =>
              key | ((source === -1 ? value : ((mask >>> source) & 1)) << bit), 0);
            const next = local[index].table[offset];
            if (!next) {
              product = null;
              break;
            }
            product = convolve(product, next, cap, meter);
          }
          if (product) add(output, product, value, cap);
        }
        if (output.size) table[mask] = output;
        terms += output.size;
        if (stored + terms + table.length > meter.maxTerms) {
          throw new Limit('Elimination factors exceed the term limit.');
        }
      }
      stored += terms + table.length;
      factors.push({ vars, table, terms: terms + table.length });
    }
    return factors.reduce((product, factor) =>
      factor.table[0] ? convolve(product, factor.table[0], cap, meter) : new Map(), ONE);
  }

  const polynomial = compute(null);
  const perCell = component.vars.map(id => compute(id));
  return { polynomial, perCell, method: 'variable elimination', width: plan.width };
}
