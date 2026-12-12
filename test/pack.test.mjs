import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Molang } from '@bridge-editor/molang';
import { unzipSync } from 'fflate';
import { read as readNbt } from 'nbtify';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BP = path.join(ROOT, 'behavior_pack');
const identifiers = new Set();
const features = new Map();
const rules = new Map();

async function walk(directory) {
  const output = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    output.push(...(entry.isDirectory() ? await walk(absolute) : [absolute]));
  }
  return output;
}
function identifierFor(file) {
  const json = JSON.parse(file);
  const [key, data] = Object.entries(json).find(([name]) => name.startsWith('minecraft:') && name !== 'format_version') ?? [];
  assert.ok(key && data, `Missing Minecraft root object in ${file}`);
  return { json, type: key, data };
}
function collectReferences(value, output = []) {
  if (Array.isArray(value)) for (const item of value) collectReferences(item, output);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (['places_feature', 'feature_to_snap'].includes(key) && typeof child === 'string') output.push(child);
      else if (key === 'features' && Array.isArray(child)) output.push(...child.filter((id) => typeof id === 'string'));
      else collectReferences(child, output);
    }
  }
  return output;
}
function collectMolang(value, pathName = '$', output = []) {
  if (Array.isArray(value)) value.forEach((item, i) => collectMolang(item, `${pathName}[${i}]`, output));
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) collectMolang(child, `${pathName}.${key}`, output);
  } else if (typeof value === 'string' && /(?:q\.|query\.|v\.|variable\.|return\s|math\.)/.test(value)) {
    output.push({ expression: value, path: pathName });
  }
  return output;
}

const assetPaths = await walk(path.join(BP, 'features'));
for (const file of assetPaths.filter((item) => item.endsWith('.json'))) {
  const parsed = identifierFor(await readFile(file, 'utf8'));
  const featureId = parsed.data.description?.identifier;
  assert.ok(featureId?.startsWith('mcterrain:'), `Bad feature identifier in ${file}`);
  assert.equal(featureId.split(':')[1], path.basename(file, '.json'), `Filename/id mismatch in ${file}`);
  assert.ok(!identifiers.has(featureId), `Duplicate feature identifier ${featureId}`);
  identifiers.add(featureId);
  features.set(featureId, { path: file, json: parsed.json, type: parsed.type, data: parsed.data });
}
for (const file of (await walk(path.join(BP, 'feature_rules'))).filter((item) => item.endsWith('.json'))) {
  const parsed = identifierFor(await readFile(file, 'utf8'));
  const ruleId = parsed.data.description?.identifier;
  assert.equal(ruleId?.split(':')[1], path.basename(file, '.json'), `Filename/id mismatch in ${file}`);
  rules.set(ruleId, { path: file, json: parsed.json, data: parsed.data });
}

test('El Behavior Pack tiene manifiesto Bedrock estable y los nombres de archivo coinciden', async () => {
  const manifest = JSON.parse(await readFile(path.join(BP, 'manifest.json'), 'utf8'));
  assert.equal(manifest.format_version, 2);
  assert.deepEqual(manifest.header.min_engine_version, [1, 26, 50]);
  assert.equal(manifest.modules.length, 1);
  assert.equal(features.size, assetPaths.filter((item) => item.endsWith('.json')).length);
  assert.equal(rules.size, 5);
});

test('Todos los enlaces entre reglas y funciones apuntan a una función existente', async () => {
  for (const [ruleId, rule] of rules) {
    const rootFeature = rule.data.description?.places_feature;
    assert.ok(features.has(rootFeature), `${ruleId} points to missing ${rootFeature}`);
  }
  for (const [featureId, feature] of features) {
    for (const reference of collectReferences(feature.data)) {
      if (reference.startsWith('mcterrain:')) assert.ok(features.has(reference), `${featureId} points to missing ${reference}`);
    }
    const structureName = feature.data.structure_name;
    if (structureName?.startsWith('mcterrain:')) {
      const file = path.join(BP, 'structures', `${structureName.replace(':', '/')}.mcstructure`);
      await readFile(file);
    }
  }
});

test('Las expresiones Molang personalizadas pueden analizarse', () => {
  const parser = new Molang();
  const expressions = [];
  for (const feature of features.values()) expressions.push(...collectMolang(feature.data));
  for (const rule of rules.values()) expressions.push(...collectMolang(rule.data));
  assert.ok(expressions.length >= 15, `Expected terrain expressions, found ${expressions.length}`);
  for (const { expression, path: expressionPath } of expressions) {
    assert.doesNotThrow(() => parser.parse(expression), `${expressionPath}: ${expression}`);
  }
});

test('Los .mcstructure son NBT little-endian válidos y tienen salas con cofres y botín', async () => {
  const structures = (await walk(path.join(BP, 'structures'))).filter((file) => file.endsWith('.mcstructure'));
  assert.equal(structures.length, 2);
  for (const file of structures) {
    const nbt = await readNbt(await readFile(file), { endian: 'little', rootName: true, bedrockLevel: false });
    const { size, structure } = nbt.data;
    const volume = size.reduce((product, value) => product * value.valueOf(), 1);
    assert.equal(structure.block_indices.length, 2);
    assert.equal(structure.block_indices[0].length, volume);
    assert.equal(structure.block_indices[1].length, volume);
    assert.ok(structure.palette.default.block_palette.some((block) => block.name === 'minecraft:chest'));
    assert.ok(Object.values(structure.palette.default.block_position_data).some((entry) => entry.block_entity_data.LootTable));
  }
  const galleryLoot = JSON.parse(await readFile(path.join(BP, 'loot_tables/chests/mcterrain/deep_gallery.json'), 'utf8'));
  assert.ok(galleryLoot.pools[0].entries.length >= 6);
});

test('El .mcpack instala los archivos del pack en la raíz de la importación', async () => {
  const archive = unzipSync(await readFile(path.join(ROOT, 'McTerrain-Bedrock-1.26.50.mcpack')));
  assert.ok(archive['manifest.json']);
  assert.ok(archive['features/soft_terrain_surface.json']);
  assert.ok(archive['structures/mcterrain/old_mine_gallery.mcstructure']);
  assert.ok(!Object.keys(archive).some((file) => file.startsWith('behavior_pack/')));
});
