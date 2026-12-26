export function add(target, source, shift = 0, max = Infinity) {
  // In-place accumulation must read the original coefficients, not terms
  // inserted or updated earlier during the same shifted addition.
  const terms = target === source ? [...source] : source;
  for (const [degree, value] of terms) {
    const key = degree + shift;
    if (key <= max) target.set(key, (target.get(key) ?? 0n) + value);
  }
  return target;
}

export function convolve(a, b, max, meter) {
  const result = new Map();
  for (const [i, x] of a) {
    for (const [j, y] of b) {
      meter.tick();
      if (i + j <= max) result.set(i + j, (result.get(i + j) ?? 0n) + x * y);
    }
  }
  return result;
}

export function binomials(meter) {
  const cache = new Map();
  return function choose(n, k) {
    if (k < 0 || k > n) return 0n;
    k = Math.min(k, n - k);
    const key = `${n}/${k}`;
    if (cache.has(key)) return cache.get(key);
    let value = 1n;
    for (let i = 1; i <= k; i++) {
      meter.tick();
      value = value * BigInt(n - k + i) / BigInt(i);
    }
    cache.set(key, value);
    return value;
  };
}

export function serial(poly) {
  return [...poly].sort((a, b) => a[0] - b[0]).map(([n, count]) => [n, String(count)]);
}

export function ratio(numerator, denominator) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' ||
      numerator < 0n || denominator <= 0n || numerator > denominator) {
    throw new RangeError('Expected an exact probability ratio');
  }
  if (numerator === 0n) return 0;
  // Round at the exact binary64 quantum, including subnormals. Neither
  // arbitrarily large integer is first converted to an overflowing Number.
  let exponent = numerator.toString(2).length - denominator.toString(2).length;
  if ((numerator << BigInt(-exponent)) < denominator) exponent--;
  if (exponent < -1075) return 0;
  const shift = exponent < -1022 ? 1074 : 52 - exponent;
  const scaled = numerator << BigInt(shift);
  let quotient = scaled / denominator;
  const twiceRemainder = 2n * (scaled % denominator);
  if (twiceRemainder > denominator ||
      (twiceRemainder === denominator && (quotient & 1n))) quotient++;
  return Number(quotient) * 2 ** (-shift);
}
