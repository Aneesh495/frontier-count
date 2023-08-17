import { count } from '../src/count.mjs';
import { makeTopology } from '../src/topology.mjs';
import { comparePolicies } from '../src/policy.mjs';
import { certifyLayout, generateCertified, verifyCertificate } from '../src/certify.mjs';
import { verifyForced } from '../src/oracle.mjs';

self.onmessage = ({ data: { type, payload, id } }) => {
  try {
    let output;
    switch (type) {
      case 'count':
        output = count(payload.problem);
        break;
      case 'compare':
        output = comparePolicies(makeTopology(payload.topology), payload.problem, payload.solved, payload.limits);
        break;
      case 'certify':
        output = generateCertified(payload.config, payload.opening);
        break;
      case 'custom-proof':
        output = certifyLayout(payload.config, payload.mines, payload.opening);
        break;
      case 'check-certificate':
        verifyCertificate(payload.config, payload.certificate);
        output = true;
        break;
      case 'verify':
        output = verifyForced(payload.problem, payload.proof);
        break;
      default:
        throw new Error('Unknown analysis request.');
    }
    self.postMessage({ id, output });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
