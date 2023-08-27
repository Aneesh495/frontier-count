import { budget, normalize, reduce, partition, Limit, Contradiction } from './constraints.mjs';
import { enumerate } from './enumerate.mjs';
import { eliminate, minDegreeOrder } from './eliminate.mjs';
import { binomials, convolve, ratio, serial } from './polynomial.mjs';
import { digest } from './random.mjs';

const ONE = new Map([[0, 1n]]);

export function count(problem, options = {}) {
  const meter = budget(options);
  try {
    if (!['auto', 'enumerate', 'eliminate'].includes(options.engine ?? 'auto')) {
      throw new Error('Unknown counting engine.');
    }
    const model = normalize(problem);
    const state = reduce(model, meter);
    const { components, off } = partition(state, meter);
    const { remaining } = state;
    const counts = components.map(component => {
      if (component.vars.length > meter.maxComponent) throw new Limit('Component exceeds the variable limit.');
      const checkWidth = options.engine !== 'enumerate' && (options.engine === 'eliminate' || component.vars.length >= 15);
      const plan = checkWidth ? minDegreeOrder(component, 8, meter) : null;
      if (!plan && options.engine === 'eliminate') throw new Limit('Elimination width bound exceeded.');
      return plan ? eliminate(component, plan, remaining, meter) : enumerate(component, remaining, meter);
    });
    const prefix = [ONE];
    const suffix = [ONE];
    let storedTerms = counts.reduce((sum, part) =>
      sum + part.polynomial.size + part.perCell.reduce((n, poly) => n + poly.size, 0), 0);
    function remember(table, poly) {
      storedTerms += poly.size;
      if (storedTerms > meter.maxTerms) throw new Limit('Global table exceeds the term limit.');
      table.push(poly);
    }
    for (const part of counts) remember(prefix, convolve(prefix.at(-1), part.polynomial, remaining, meter));
    for (let i = counts.length - 1; i >= 0; i--) {
      remember(suffix, convolve(suffix.at(-1), counts[i].polynomial, remaining, meter));
    }
    const frontier = prefix.at(-1);
    const choose = binomials(meter);
    const offCount = off.length;
    function weight(poly, free, needed) {
      let sum = 0n;
      for (const [degree, coefficient] of poly) {
        meter.tick();
        sum += coefficient * choose(free, needed - degree);
      }
      return sum;
    }
    const models = weight(frontier, offCount, remaining);
    if (models === 0n) throw new Contradiction('No assignment satisfies the clues and total mine count.');
    const numerators = new Array(model.size).fill(null);
    const freeMined = offCount ? weight(frontier, offCount - 1, remaining - 1) : 0n;
    for (const id of off) numerators[id] = freeMined;
    for (let i = 0; i < counts.length; i++) {
      const rest = convolve(prefix[i], suffix[counts.length - i - 1], remaining, meter);
      const completions = new Map();
      for (const degree of counts[i].polynomial.keys()) {
        completions.set(degree, weight(rest, offCount, remaining - degree));
      }
      for (const [local, poly] of counts[i].perCell.entries()) {
        let numerator = 0n;
        for (const [degree, coefficient] of poly) {
          meter.tick();
          numerator += coefficient * completions.get(degree);
        }
        numerators[components[i].vars[local]] = numerator;
      }
    }

    const proofs = [];
    const distinct = new Map();
    const labels = [];
    const marginals = numerators.map((value, id) => {
      if (model.visible[id] !== null) {
        labels.push(null);
        return null;
      }
      const premise = model.fixed[id];
      const numerator = premise === -1 ? value : BigInt(premise) * models;
      const forced = numerator === 0n ? 0 : (numerator === models ? 1 : null);
      if (forced !== null) {
        proofs.push({ id, value: forced, reason: model.reasons[id] ?? { type: 'model-count' } });
      }
      if (!distinct.has(numerator)) {
        distinct.set(numerator, {
          index: distinct.size,
          marginal: {
            numerator: String(numerator),
            p: model.prior === 'uniform' ? ratio(numerator, models) : null,
            forced
          }
        });
      }
      const entry = distinct.get(numerator);
      labels.push(entry.index);
      return entry.marginal;
    });
    const details = components.map(({ vars, rows }, i) => ({
      vars, rows: rows.map(({ vars, target, source }) => ({ vars, target, source })),
      polynomial: serial(counts[i].polynomial),
      method: counts[i].method,
      branches: counts[i].branches,
      width: counts[i].width
    }));
    const summary = {
      models: String(models), marginals, proofs, components: details,
      offFrontier: off, remaining, frontier: serial(frontier)
    };
    const commitment = digest(JSON.stringify({
      models: summary.models, labels,
      numerators: [...distinct.values()].map(entry => entry.marginal.numerator),
      components: details.map(component => component.polynomial)
    }));
    return { status: 'exact', prior: model.prior, ...summary, commitment, stats: meter.stats() };
  } catch (error) {
    if (error instanceof Limit || error instanceof Contradiction) {
      const status = error instanceof Limit ? 'unknown' : 'contradiction';
      return { status, reason: error.message, stats: meter.stats() };
    }
    throw error;
  }
}
