import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { createPackAssets } from './create-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK = path.join(ROOT, 'behavior_pack');
const OUTPUT = path.join(ROOT, 'McTerrain-Bedrock-1.26.50.mcpack');

await createPackAssets();

async function collect(folder, prefix = '') {
  const entries = await readdir(folder, { withFileTypes: true });
  const files = {};
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = path.join(folder, entry.name);
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(files, await collect(absolute, relative));
    else files[relative] = new Uint8Array(await readFile(absolute));
  }
  return files;
}

const files = await collect(PACK);
const archive = zipSync(files, { level: 9 });
await mkdir(ROOT, { recursive: true });
await writeFile(OUTPUT, archive);
console.log(`Creado: ${path.basename(OUTPUT)} (${(archive.byteLength / 1024).toFixed(1)} KiB, ${Object.keys(files).length} archivos)`);
