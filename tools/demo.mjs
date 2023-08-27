import { readJson, same } from './io.mjs';
import { Game, replay } from '../src/game.mjs';
import { count } from '../src/count.mjs';
import { tinyOracle, verifyForced } from '../src/oracle.mjs';

export async function wrappedDemo() {
  const fixture = await readJson(new URL('../fixtures/wrapped.json', import.meta.url));
  const game = new Game(fixture.config);
  for (const id of fixture.reveals) game.apply({ type: 'reveal', id });
  const problem = game.problem();
  const result = count(problem);
  const oracle = tinyOracle(problem, 24);
  const proof = result.proofs?.find(item => item.id === fixture.forced);
  if (result.models !== fixture.models || String(oracle.models) !== fixture.models || !proof ||
      proof.value !== 0 || !same(result.components.map(c => c.polynomial), fixture.components) ||
      !same(result.offFrontier, fixture.off)) {
    throw new Error('The wrapped demonstration diverged from the frozen fixture.');
  }
  const checked = verifyForced(problem, proof);
  if (checked !== 'verified') throw new Error('The wrapped demonstration proof did not verify.');
  const delta = game.apply({ type: 'reveal', id: fixture.forced });
  const record = game.record();
  const reconstructed = replay(record).fingerprint();
  return {
    fixture, problem, proof, verified: checked, models: result.models, marginals: result.marginals,
    commitment: result.commitment, delta, record, reconstructed
  };
}
