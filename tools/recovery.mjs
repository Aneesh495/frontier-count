import { PLAN, PROFILES, certifiedRun } from './workloads.mjs';

export function recoverCertifiedInputs() {
  const legacy = { ...PLAN.generationLimits, fallbackLayouts: 0 };
  const rows = [];
  let submitted = 0;
  let originallyCertified = 0;
  for (const profile of Object.keys(PROFILES)) {
    let completed = 0;
    for (let index = 0; index < PLAN.certifiedSubmissionsPerGeometry && completed < PLAN.certifiedPerGeometry; index++) {
      const original = certifiedRun(profile, index, legacy);
      submitted++;
      if (original.status === 'certified') {
        completed++;
        originallyCertified++;
        continue;
      }
      const current = certifiedRun(profile, index);
      rows.push({
        profile, index, seed: original.seed, opening: original.opening,
        original: original.certificate, recovered: current.certificate, result: current.result
      });
    }
  }

  const recovered = rows.filter(row => row.recovered.status === 'certified').length;
  return {
    profile: 'bounded-seed-retry-recovery-v1', submitted, originallyCertified,
    previouslyUnresolved: rows.length, recovered, remaining: rows.length - recovered, rows
  };
}
