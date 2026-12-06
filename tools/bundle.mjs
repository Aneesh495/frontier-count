import { execFileSync } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readBounded, sha256, writeJson } from './io.mjs';

export const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
export function sourceIdentity(clean = true) {
  const stamp = JSON.parse(readFileSync(new URL('../.source-identity', import.meta.url), 'utf8'));
  if (/^[0-9a-f]{40,64}$/.test(stamp.commit) && /^[0-9a-f]{40,64}$/.test(stamp.tree)) {
    if (clean) throw new Error('Decisive evidence requires a clean Git checkout.');
    return { ...stamp, archive: true };
  }
  const dirty = git('status', '--porcelain=v1');
  if (clean && dirty) throw new Error('Decisive evidence requires a clean checkout.');
  return { commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'), dirty: Boolean(dirty) };
}

async function entries(root, dir = root) {
  const listing = await readdir(dir, { withFileTypes: true });
  const result = [];
  for (const item of listing) {
    const path = join(dir, item.name);
    if (item.isDirectory()) result.push(...await entries(root, path));
    else if (item.isFile() && relative(root, path) !== 'manifest.json') result.push(relative(root, path));
    else if (!item.isFile()) throw new Error('Evidence must contain only directories and regular files.');
  }
  return result.sort();
}

export async function measure(directory) {
  const checked = {};
  let bytes = 0;
  const files = await entries(directory);
  if (files.length > 40) throw new Error('Too many evidence files.');
  for (const name of files) {
    const file = join(directory, name);
    const size = (await stat(file)).size;
    bytes += size;
    if (size > 32_000_000 || bytes > 100_000_000) throw new Error('Evidence exceeds its byte limit.');
    checked[name] = { size, sha256: sha256(await readFile(file)) };
  }
  return checked;
}

export async function manifest(directory, source) {
  const result = { version: 1, source, files: await measure(directory) };
  await writeJson(join(directory, 'manifest.json'), result);
  return result;
}

export async function readRows(directory, name) {
  const content = await readBounded(join(directory, name), 32_000_000);
  const lines = content.trim() ? content.trimEnd().split('\n') : [];
  if (lines.length > 12_000) throw new Error('Evidence row cap exceeded.');
  return lines.map(line => JSON.parse(line));
}
