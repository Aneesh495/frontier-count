import { createHash, randomUUID } from 'node:crypto';
import { open, readFile, rename, rm, stat } from 'node:fs/promises';

export const stable = value => JSON.stringify(value, (_, item) => typeof item === 'bigint' ? String(item) : item);
export const sha256 = content => createHash('sha256').update(content).digest('hex');
export const same = (a, b) => stable(a) === stable(b);

export async function readBounded(file, max = 16_000_000) {
  if ((await stat(file)).size > max) throw new Error(`Input exceeds the byte limit: ${file}`);
  const bytes = await readFile(file);
  if (bytes.length > max) throw new Error(`Input exceeds the byte limit: ${file}`);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`Input is not valid UTF-8: ${file}`);
  }
}

export async function readJson(file, max) {
  return JSON.parse(await readBounded(file, max));
}

export async function writeAtomic(file, data) {
  const temporary = `${file}.tmp-${randomUUID()}`;
  try {
    const handle = await open(temporary, 'wx');
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export const writeJson = (file, data) =>
  writeAtomic(file, JSON.stringify(data, (_, value) => typeof value === 'bigint' ? String(value) : value, 2) + '\n');
