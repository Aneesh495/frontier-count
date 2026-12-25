import { count } from '../src/count.mjs';
import { pairSupport } from '../src/pair-support.mjs';
import { replay } from '../src/game.mjs';
import { certifyLayout, generateCertified, synthesizeAmbiguous, verifyCertificate } from '../src/certify.mjs';
import { wrappedDemo } from './demo.mjs';
import { readJson, writeJson } from './io.mjs';

const usage = 'Use demo, count INPUT, pair INPUT, certify INPUT, ambiguous INPUT, verify-certificate INPUT, or replay [INPUT].';

// Input problems are reported as one line that names the file, rather than the
// raw filesystem or destructuring error.
async function readInput(file, command) {
  if (!file) throw new Error(command + ' needs an input file. ' + usage);
  let value;
  try {
    value = await readJson(file);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Input file not found: ' + file);
    if (error.code === 'EISDIR') throw new Error('Input is a directory, not a JSON file: ' + file);
    if (error instanceof SyntaxError) throw new Error('Input is not valid JSON: ' + file);
    throw error;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Input must be a JSON object: ' + file);
  }
  return value;
}

async function main() {
  const [command, input, destination] = process.argv.slice(2);
  let result;
  let output = destination;
  switch (command) {
    case 'demo':
      result = await wrappedDemo();
      output = input;
      break;
    case 'pair': {
      const {problem,ids,options}=await readInput(input,'pair');
      result=pairSupport(problem,ids,options);
      break;
    }
    case 'count':
      result = count(await readInput(input, 'count'));
      break;
    case 'certify':
    case 'ambiguous': {
      const { config, mines, opening, options } = await readInput(input, command);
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
      const { config, certificate } = await readInput(input, 'verify-certificate');
      result = verifyCertificate(config, certificate).fingerprint();
      break;
    }
    case 'replay': {
      const source = input ? await readInput(input, 'replay') : await wrappedDemo();
      const record = source.record ?? source;
      if (record.certificate) verifyCertificate(record.config, record.certificate);
      result = replay(record).fingerprint();
      break;
    }
    default:
      throw new Error(usage);
  }
  if (output) await writeJson(output, result);
  else console.log(JSON.stringify(result, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
