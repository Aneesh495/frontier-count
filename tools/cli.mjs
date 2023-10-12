import { count } from '../src/count.mjs';
import { replay } from '../src/game.mjs';
import { certifyLayout, generateCertified, synthesizeAmbiguous, verifyCertificate } from '../src/certify.mjs';
import { wrappedDemo } from './demo.mjs';
import { readJson, writeJson } from './io.mjs';

async function main() {
  const [command, input, destination] = process.argv.slice(2);
  let result;
  let output = destination;
  switch (command) {
    case 'demo':
      result = await wrappedDemo();
      output = input;
      break;
    case 'count':
      result = count(await readJson(input));
      break;
    case 'certify':
    case 'ambiguous': {
      const { config, mines, opening, options } = await readJson(input);
      if (command === 'ambiguous') result = synthesizeAmbiguous(config, opening, options);
      else {
        const certificate = mines
          ? certifyLayout(config, mines, opening, options)
          : generateCertified(config, opening, options);
        if (certificate.status === 'certified') verifyCertificate(config, certificate, options);
        result = { config, certificate };
      }
      const status = result.certificate?.status ?? result.status;
      if (!['certified', 'requires-risk'].includes(status) || (command === 'certify' && status !== 'certified')) {
        process.exitCode = 2;
      }
      break;
    }
    case 'verify-certificate': {
      const { config, certificate } = await readJson(input);
      result = verifyCertificate(config, certificate).fingerprint();
      break;
    }
    case 'replay': {
      const source = input ? await readJson(input) : await wrappedDemo();
      const record = source.record ?? source;
      if (record.certificate) verifyCertificate(record.config, record.certificate);
      result = replay(record).fingerprint();
      break;
    }
    default:
      throw new Error('Use demo, count INPUT, certify INPUT, ambiguous INPUT, verify-certificate INPUT, or replay [INPUT].');
  }
  if (output) await writeJson(output, result);
  else console.log(JSON.stringify(result, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
