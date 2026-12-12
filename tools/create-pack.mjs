import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAG, Int8, Int32, write as writeNbt } from 'nbtify';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BP = path.join(ROOT, 'behavior_pack');
const FORMAT = '1.26.50';
const NS = 'mcterrain';
const uuid = {
  header: '02355cc3-f8ce-4e3a-8c52-d2b8e8d9dadb',
  module: '65259495-7efa-4cc6-bebc-bda97003b3d3',
};

const id = (name) => `${NS}:${name}`;
const molang = {
  lowland: "q.has_biome_tag('overworld') && !q.has_biome_tag('mountains') && !q.has_biome_tag('mountain') && !q.has_biome_tag('extreme_hills') && !q.has_biome_tag('ocean') && !q.has_biome_tag('river') && !q.has_biome_tag('beach') && !q.has_biome_tag('caves') && !q.has_biome_tag('swamp')",
  surface: 'q.above_top_solid(v.worldx, v.worldz)',
  plateau: '70 + q.noise(v.worldx/192, v.worldz/192)*2 + q.noise(v.worldx/54, v.worldz/54)*0.45',
  // A few broad, smooth ridges: one low-frequency mountain chain with slight detail.
  ridge: 'math.max(0, (q.noise(v.worldx/245, v.worldz/245) - 0.52)*164 + q.noise(v.worldx/78, v.worldz/78)*1.7)',
  // Stable, widely spaced volcano centres. Noise jitters each cell so they do not form a grid.
  volcanoRadius: "t.cellx=math.floor(v.worldx/320+0.5); t.cellz=math.floor(v.worldz/320+0.5); t.cx=t.cellx*320+q.noise(t.cellx*1.137+31, t.cellz*1.137-19)*40; t.cz=t.cellz*320+q.noise(t.cellx*1.137-71, t.cellz*1.137+43)*40; t.dx=v.worldx-t.cx; t.dz=v.worldz-t.cz; return math.sqrt(t.dx*t.dx+t.dz*t.dz);",
};

function peakHeight(kind) {
  if (kind === 'ridge') {
    return `t.height=math.floor(${molang.ridge}); return math.max(0, t.height);`;
  }
  return `t.cellx=math.floor(v.worldx/320+0.5); t.cellz=math.floor(v.worldz/320+0.5); t.cx=t.cellx*320+q.noise(t.cellx*1.137+31, t.cellz*1.137-19)*40; t.cz=t.cellz*320+q.noise(t.cellx*1.137-71, t.cellz*1.137+43)*40; t.dx=v.worldx-t.cx; t.dz=v.worldz-t.cz; t.r=math.sqrt(t.dx*t.dx+t.dz*t.dz); t.height=math.floor(math.max(0, 66*math.max(0, 1-t.r/36)-26*math.max(0, 1-t.r/8)+q.noise(v.worldx/14,v.worldz/14)*1.2)); return t.height;`;
}
function plateauHeight() {
  return `t.height=math.floor(${molang.plateau}); return t.height;`;
}

async function saveJson(directory, filename, data) {
  const target = path.join(BP, directory, filename);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(data, null, 2)}\n`);
}
function single(idName, block, extra = {}) {
  return {
    format_version: FORMAT,
    'minecraft:single_block_feature': {
      description: { identifier: id(idName) },
      places_block: typeof block === 'string' ? { name: block } : block,
      enforce_placement_rules: false,
      enforce_survivability_rules: false,
      may_replace: ['minecraft:air'],
      ...extra,
    },
  };
}
function scatter(idName, places, distribution, extra = {}) {
  return {
    format_version: FORMAT,
    'minecraft:scatter_feature': {
      description: { identifier: id(idName) },
      places_feature: id(places),
      distribution: {
        coordinate_eval_order: 'xzy',
        x: 0,
        z: 0,
        ...distribution,
      },
      ...extra,
    },
  };
}
function conditional(idName, conditionalFeatures, earlyOut = 'placement_success') {
  return {
    format_version: FORMAT,
    'minecraft:conditional_list': {
      description: { identifier: id(idName) },
      conditional_features: conditionalFeatures.map((entry) => ({
        places_feature: id(entry.places),
        ...(entry.condition ? { condition: entry.condition } : {}),
      })),
      early_out_scheme: earlyOut,
    },
  };
}
function aggregate(idName, children) {
  return {
    format_version: FORMAT,
    'minecraft:aggregate_feature': {
      description: { identifier: id(idName) },
      features: children.map(id),
    },
  };
}
function featureRule(ruleName, featureName, placementPass, distribution, biomeFilter) {
  return {
    format_version: FORMAT,
    'minecraft:feature_rules': {
      description: { identifier: id(ruleName), places_feature: id(featureName) },
      conditions: {
        placement_pass: placementPass,
        'minecraft:biome_filter': biomeFilter,
      },
      distribution,
    },
  };
}
const lowlandFilter = {
  any_of: ['plains', 'forest', 'savanna', 'taiga', 'jungle', 'swamp'].map((tag) => ({
    test: 'has_biome_tag', operator: '==', value: tag,
  })),
};
const overworldFilter = [{ test: 'has_biome_tag', operator: '==', value: 'overworld' }];
const fullChunkGrid = {
  iterations: 256,
  coordinate_eval_order: 'xzy',
  x: { distribution: 'fixed_grid', extent: [0, 15] },
  y: 'query.above_top_solid(variable.worldx, variable.worldz)',
  z: { distribution: 'fixed_grid', extent: [0, 15] },
};

async function makeFeatures() {
  // Soil fill for gentle lowlands.
  await saveJson('features', 'terrace_dirt_block.json', single('terrace_dirt_block', 'minecraft:dirt'));
  await saveJson('features', 'terrace_grass_block.json', single('terrace_grass_block', 'minecraft:grass_block'));
  const terraceCount = `math.floor(math.max(0, (${molang.plateau}) - (${molang.surface})))`;
  await saveJson('features', 'terrace_dirt_column.json', scatter('terrace_dirt_column', 'terrace_dirt_block', {
    iterations: `t.count=${terraceCount}; return t.count;`,
    y: { distribution: 'fixed_grid', extent: [0, `(${terraceCount})-1`] },
  }));
  await saveJson('features', 'terrace_grass_cap.json', scatter('terrace_grass_cap', 'terrace_grass_block', {
    iterations: 1,
    y: `math.floor((${molang.plateau}) - (${molang.surface}))`,
  }));
  await saveJson('features', 'soft_terrain_surface.json', aggregate('soft_terrain_surface', [
    'terrace_dirt_column', 'terrace_grass_cap',
  ]));

  // A broad, noise-shaped mountain chain built upward from the existing terrain.
  await saveJson('features', 'ridge_stone_block.json', single('ridge_stone_block', 'minecraft:stone'));
  const ridgeCount = `math.floor(math.max(0, ${molang.ridge}))`;
  await saveJson('features', 'ridge_stone_column.json', scatter('ridge_stone_column', 'ridge_stone_block', {
    iterations: `t.count=${ridgeCount}; return t.count;`,
    y: { distribution: 'fixed_grid', extent: [0, `(${ridgeCount})-1`] },
  }));
  await saveJson('features', 'ridge_grass_cap.json', single('ridge_grass_cap', 'minecraft:grass_block'));
  await saveJson('features', 'ridge_snow_cap.json', single('ridge_snow_cap', {
    name: 'minecraft:snow_layer',
    states: { height: 7, covered_bit: false },
  }));
  await saveJson('features', 'ridge_cap.json', conditional('ridge_cap', [
    { places: 'ridge_snow_cap', condition: 'v.worldy >= 126' },
    { places: 'ridge_grass_cap' },
  ]));
  const ridgeCap = `(${molang.ridge})`;
  await saveJson('features', 'ridge_cap_at_height.json', scatter('ridge_cap_at_height', 'ridge_cap', {
    iterations: 1,
    y: `math.floor(${ridgeCap})`,
  }));
  await saveJson('features', 'gentle_ridge.json', aggregate('gentle_ridge', [
    'ridge_stone_column', 'ridge_cap_at_height',
  ]));

  // Locally centered stratovolcano cones with a visible blackstone/magma crater.
  for (const [name, block] of [
    ['volcano_basalt_block', 'minecraft:basalt'],
    ['volcano_crater_blackstone', 'minecraft:blackstone'],
    ['volcano_crater_magma', 'minecraft:magma'],
  ]) await saveJson('features', `${name}.json`, single(name, block));
  const volcanoCount = `math.floor(math.max(0, ${peakHeight('volcano')}))`;
  await saveJson('features', 'volcano_basalt_column.json', scatter('volcano_basalt_column', 'volcano_basalt_block', {
    iterations: `t.count=${volcanoCount}; return t.count;`,
    y: { distribution: 'fixed_grid', extent: [0, `(${volcanoCount})-1`] },
  }));
  await saveJson('features', 'volcano_crater_surface.json', conditional('volcano_crater_surface', [
    { places: 'volcano_crater_magma', condition: `${molang.volcanoRadius} < 3.7` },
    { places: 'volcano_crater_blackstone', condition: `${molang.volcanoRadius} < 9` },
    { places: 'volcano_basalt_block' },
  ]));
  await saveJson('features', 'volcano_cap_at_height.json', scatter('volcano_cap_at_height', 'volcano_crater_surface', {
    iterations: 1,
    y: peakHeight('volcano'),
  }));
  await saveJson('features', 'stratovolcano.json', aggregate('stratovolcano', [
    'volcano_basalt_column', 'volcano_cap_at_height',
  ]));

  // Choose one local landform per column. Aggregate features are unordered, so each
  // cap uses the same absolute height and origin as its non-overlapping rock column.
  await saveJson('features', 'surface_landforms.json', conditional('surface_landforms', [
    { places: 'stratovolcano', condition: `(${molang.lowland}) && (${molang.volcanoRadius}) < 36` },
    { places: 'gentle_ridge', condition: `(${molang.lowland}) && (${molang.ridge}) > 0` },
    {
      places: 'soft_terrain_surface',
      condition: `(${molang.lowland}) && (${molang.surface}) < (${molang.plateau})`,
    },
  ]));

  // Underground decoration: an extra, deliberately restrained cave-carver pass.
  await saveJson('features', 'cave_carver.json', {
    format_version: FORMAT,
    'minecraft:cave_carver_feature': {
      description: { identifier: id('cave_carver') },
      fill_with: 'minecraft:air',
      width_modifier: 'math.random(0.55, 0.95)',
      skip_carve_chance: 6,
      height_limit: 52,
    },
  });
  await saveJson('features', 'echo_geode.json', {
    format_version: FORMAT,
    'minecraft:geode_feature': {
      description: { identifier: id('echo_geode') },
      filler: 'minecraft:air',
      inner_layer: 'minecraft:amethyst_block',
      alternate_inner_layer: 'minecraft:budding_amethyst',
      middle_layer: 'minecraft:calcite',
      outer_layer: 'minecraft:smooth_basalt',
      inner_placements: [{
        name: 'minecraft:amethyst_cluster',
        states: { amethyst_cluster_type: 'small' },
      }],
      min_outer_wall_distance: 2,
      max_outer_wall_distance: 4,
      min_distribution_points: 2,
      max_distribution_points: 4,
      min_point_offset: 1,
      max_point_offset: 3,
      max_radius: 10,
      crack_point_offset: 2,
      generate_crack_chance: 0.55,
      base_crack_size: 2.0,
      noise_multiplier: 0.025,
      use_potential_placements_chance: 0.25,
      use_alternate_layer0_chance: 0.12,
      placements_require_layer0_alternate: true,
      invalid_blocks_threshold: 1,
    },
  });
  await saveJson('features', 'cave_glow_lichen.json', {
    format_version: FORMAT,
    'minecraft:multiface_feature': {
      description: { identifier: id('cave_glow_lichen') },
      places_block: 'minecraft:glow_lichen',
      search_range: 6,
      can_place_on_floor: true,
      can_place_on_ceiling: true,
      can_place_on_wall: true,
      chance_of_spreading: 0.035,
      can_place_on: [
        'minecraft:stone', 'minecraft:deepslate', 'minecraft:tuff',
        'minecraft:calcite', 'minecraft:smooth_basalt', 'minecraft:granite',
        'minecraft:diorite', 'minecraft:andesite',
      ],
    },
  });

  // Complete underground structures are generated as little-endian .mcstructure assets.
  await saveJson('features', 'mineshaft_roll.json', scatter('mineshaft_roll', 'mineshaft_variant', {
    iterations: 1,
    y: { distribution: 'uniform', extent: [-42, -27] },
  }));
  await saveJson('features', 'mineshaft_variant.json', conditional('mineshaft_variant', [
    { places: 'old_mine_gallery', condition: 'q.noise(v.worldx/96, v.worldz/96) > 0' },
    { places: 'geode_survey_room' },
  ]));
  for (const [file, data] of Object.entries(structureFeatures)) {
    await saveJson('features', file, data);
  }
}

const replaceableMineBlocks = [
  'minecraft:air', 'minecraft:stone', 'minecraft:deepslate', 'minecraft:tuff',
  'minecraft:granite', 'minecraft:diorite', 'minecraft:andesite', 'minecraft:gravel',
  'minecraft:dirt', 'minecraft:calcite', 'minecraft:dripstone_block',
];
function structureFeature(idName, structureName) {
  return {
    format_version: FORMAT,
    'minecraft:structure_template_feature': {
      description: { identifier: id(idName) },
      structure_name: `${NS}:${structureName}`,
      adjustment_radius: 3,
      facing_direction: 'south',
      ground_level: 0,
      constraints: {
        block_intersection: { block_allowlist: replaceableMineBlocks },
      },
    },
  };
}
const structureFeatures = {
  'old_mine_gallery.json': structureFeature('old_mine_gallery', 'old_mine_gallery'),
  'geode_survey_room.json': structureFeature('geode_survey_room', 'geode_survey_room'),
};

async function makeFeatureRules() {
  await saveJson('feature_rules', 'soft_lowlands.json', featureRule(
    'soft_lowlands', 'surface_landforms', 'first_pass', fullChunkGrid, lowlandFilter,
  ));
  await saveJson('feature_rules', 'new_cave_pass.json', featureRule(
    'new_cave_pass', 'cave_carver', 'pregeneration_pass', {
      iterations: 1,
      scatter_chance: 0.42,
      coordinate_eval_order: 'xzy',
      x: { distribution: 'uniform', extent: [0, 15] },
      y: 'query.heightmap(variable.worldx, variable.worldz) - 30',
      z: { distribution: 'uniform', extent: [0, 15] },
    },
    overworldFilter,
  ));
  await saveJson('feature_rules', 'cave_crystal_geodes.json', featureRule(
    'cave_crystal_geodes', 'echo_geode', 'underground_pass', {
      iterations: 1,
      scatter_chance: 0.1,
      coordinate_eval_order: 'xzy',
      x: { distribution: 'uniform', extent: [0, 15] },
      y: 'query.heightmap(variable.worldx, variable.worldz) - math.random_integer(28, 48)',
      z: { distribution: 'uniform', extent: [0, 15] },
    },
    overworldFilter,
  ));
  await saveJson('feature_rules', 'glowing_cave_walls.json', featureRule(
    'glowing_cave_walls', 'cave_glow_lichen', 'after_underground_pass', {
      iterations: 8,
      scatter_chance: 0.9,
      coordinate_eval_order: 'xzy',
      x: { distribution: 'uniform', extent: [0, 15] },
      y: 'query.heightmap(variable.worldx, variable.worldz) - 30',
      z: { distribution: 'uniform', extent: [0, 15] },
    },
    overworldFilter,
  ));
  await saveJson('feature_rules', 'forgotten_mines.json', featureRule(
    'forgotten_mines', 'mineshaft_roll', 'underground_pass', {
      iterations: 1,
      scatter_chance: 1,
      coordinate_eval_order: 'xzy',
      x: { distribution: 'uniform', extent: [0, 15] },
      y: 'query.heightmap(variable.worldx, variable.worldz)',
      z: { distribution: 'uniform', extent: [0, 15] },
    },
    overworldFilter,
  ));
}

function blockPaletteEntry(name, states = {}) {
  return { name, states, version: new Int32(18168865) };
}
function createMcstructure({ size, blocks, chestLootTables }) {
  const volume = size[0] * size[1] * size[2];
  const palette = [];
  const paletteIndex = new Map();
  const positions = {};
  const getPaletteIndex = (block) => {
    const key = JSON.stringify([block.name, block.states ?? {}]);
    if (!paletteIndex.has(key)) {
      paletteIndex.set(key, palette.length);
      palette.push(blockPaletteEntry(block.name, block.states ?? {}));
    }
    return paletteIndex.get(key);
  };
  const blocksByIndex = new Int32Array(volume).fill(-1);
  for (const [coord, block] of blocks) {
    const [x, y, z] = coord.split(',').map(Number);
    const index = x * size[1] * size[2] + y * size[2] + z;
    const blockIndex = getPaletteIndex(block);
    blocksByIndex[index] = blockIndex;
    if (block.lootTable) {
      positions[index] = {
        block_entity_data: {
          id: 'Chest',
          isMovable: new Int8(1),
          x: new Int32(x), y: new Int32(y), z: new Int32(z),
          LootTable: block.lootTable,
          LootTableSeed: 0n,
        },
      };
    }
  }
  // The void-free primary layer uses explicit air blocks for the mined chamber;
  // the secondary layer is all void so it does not restore the excavated stone.
  const primary = Array.from(blocksByIndex, (value) => new Int32(value));
  const secondary = Array.from({ length: volume }, () => new Int32(-1));
  const root = {
    format_version: new Int32(1),
    size: size.map((value) => new Int32(value)),
    structure: {
      block_indices: [primary, secondary],
      entities: [],
      palette: {
        default: {
          block_palette: palette,
          block_position_data: positions,
        },
      },
    },
    structure_world_origin: [new Int32(0), new Int32(0), new Int32(0)],
  };
  const bytes = writeNbt(root, { endian: 'little', rootName: '', compression: null, bedrockLevel: false });
  return bytes;
}
function setBlock(map, x, y, z, name, states = {}, lootTable = undefined) {
  map.set(`${x},${y},${z}`, { name: `minecraft:${name}`, states, ...(lootTable ? { lootTable } : {}) });
}

function makeGallery() {
  const size = [11, 7, 13];
  const blocks = new Map();
  for (let x = 0; x < size[0]; x++) for (let z = 0; z < size[2]; z++) {
    setBlock(blocks, x, 0, z, (x + z) % 7 === 0 ? 'cobbled_deepslate' : 'deepslate_bricks');
    setBlock(blocks, x, 6, z, (x === 0 || x === 10 || z === 0 || z === 12) ? 'deepslate_bricks' : 'tuff');
  }
  for (let z = 0; z < size[2]; z++) for (let y = 1; y <= 5; y++) {
    setBlock(blocks, 0, y, z, 'deepslate_bricks');
    setBlock(blocks, 10, y, z, 'deepslate_bricks');
    for (let x = 1; x <= 9; x++) setBlock(blocks, x, y, z, 'air');
  }
  for (const z of [1, 6, 11]) {
    for (let y = 1; y <= 5; y++) for (const x of [1, 9]) {
      setBlock(blocks, x, y, z, 'spruce_log', { pillar_axis: 'y' });
    }
    for (let x = 1; x <= 9; x++) setBlock(blocks, x, 5, z, 'spruce_log', { pillar_axis: 'x' });
    setBlock(blocks, 5, 4, z, 'soul_lantern', { hanging: true });
  }
  for (let z = 2; z <= 10; z++) setBlock(blocks, 5, 1, z, 'rail', { rail_direction: new Int32(4) });
  setBlock(blocks, 8, 1, 4, 'chest', { 'minecraft:cardinal_direction': 'north' }, 'loot_tables/chests/mcterrain/deep_gallery.json');
  setBlock(blocks, 7, 1, 4, 'mossy_cobblestone');
  setBlock(blocks, 2, 1, 8, 'web');
  setBlock(blocks, 8, 2, 10, 'coal_ore');
  setBlock(blocks, 2, 2, 2, 'iron_ore');
  return createMcstructure({ size, blocks, chestLootTables: 1 });
}
function makeSurveyRoom() {
  const size = [9, 7, 9];
  const blocks = new Map();
  for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) {
    setBlock(blocks, x, 0, z, (x === 4 && z === 4) ? 'polished_deepslate' : 'deepslate_tiles');
    setBlock(blocks, x, 6, z, 'tuff_bricks');
  }
  for (let y = 1; y <= 5; y++) for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) {
    const wall = x === 0 || x === 8 || z === 0 || z === 8;
    setBlock(blocks, x, y, z, wall ? 'tuff_bricks' : 'air');
  }
  for (const [x, z] of [[1, 1], [7, 1], [1, 7], [7, 7]]) {
    for (let y = 1; y <= 5; y++) setBlock(blocks, x, y, z, 'polished_basalt', { pillar_axis: 'y' });
    setBlock(blocks, x, 4, z, 'lantern', { hanging: true });
  }
  setBlock(blocks, 4, 1, 3, 'budding_amethyst');
  setBlock(blocks, 4, 2, 3, 'amethyst_block');
  setBlock(blocks, 3, 1, 3, 'calcite');
  setBlock(blocks, 5, 1, 3, 'calcite');
  setBlock(blocks, 4, 1, 4, 'calcite');
  setBlock(blocks, 4, 1, 6, 'chest', { 'minecraft:cardinal_direction': 'south' }, 'loot_tables/chests/mcterrain/survey_cache.json');
  setBlock(blocks, 4, 1, 5, 'polished_deepslate');
  setBlock(blocks, 2, 1, 2, 'raw_iron_block');
  setBlock(blocks, 6, 1, 2, 'raw_copper_block');
  return createMcstructure({ size, blocks, chestLootTables: 1 });
}

const lootTables = {
  'deep_gallery.json': {
    pools: [
      {
        rolls: { min: 3, max: 6 },
        entries: [
          { type: 'item', name: 'minecraft:iron_ingot', weight: 10, functions: [{ function: 'set_count', count: { min: 1, max: 4 } }] },
          { type: 'item', name: 'minecraft:coal', weight: 9, functions: [{ function: 'set_count', count: { min: 2, max: 7 } }] },
          { type: 'item', name: 'minecraft:rail', weight: 7, functions: [{ function: 'set_count', count: { min: 2, max: 8 } }] },
          { type: 'item', name: 'minecraft:torch', weight: 8, functions: [{ function: 'set_count', count: { min: 2, max: 7 } }] },
          { type: 'item', name: 'minecraft:bread', weight: 5, functions: [{ function: 'set_count', count: { min: 1, max: 3 } }] },
          { type: 'item', name: 'minecraft:iron_pickaxe', weight: 2 },
          { type: 'item', name: 'minecraft:gold_ingot', weight: 2, functions: [{ function: 'set_count', count: { min: 1, max: 2 } }] },
        ],
      },
    ],
  },
  'survey_cache.json': {
    pools: [
      {
        rolls: { min: 3, max: 5 },
        entries: [
          { type: 'item', name: 'minecraft:amethyst_shard', weight: 10, functions: [{ function: 'set_count', count: { min: 2, max: 7 } }] },
          { type: 'item', name: 'minecraft:gold_ingot', weight: 6, functions: [{ function: 'set_count', count: { min: 1, max: 3 } }] },
          { type: 'item', name: 'minecraft:lapis_lazuli', weight: 6, functions: [{ function: 'set_count', count: { min: 2, max: 7 } }] },
          { type: 'item', name: 'minecraft:diamond', weight: 2 },
          { type: 'item', name: 'minecraft:emerald', weight: 2 },
          { type: 'item', name: 'minecraft:redstone', weight: 5, functions: [{ function: 'set_count', count: { min: 2, max: 6 } }] },
          { type: 'item', name: 'minecraft:iron_ingot', weight: 5, functions: [{ function: 'set_count', count: { min: 1, max: 4 } }] },
        ],
      },
    ],
  },
};

export async function createPackAssets() {
  await mkdir(path.join(BP, 'loot_tables/chests/mcterrain'), { recursive: true });
  await mkdir(path.join(BP, 'structures/mcterrain'), { recursive: true });
  const manifest = {
    format_version: 2,
    header: {
      name: 'McTerrain — Relieve suave',
      description: 'Llanuras más suaves, montañas, volcanes, cuevas iluminadas y minas nuevas. Requiere Minecraft Bedrock 1.26.50 o posterior.',
      uuid: uuid.header,
      version: [1, 0, 0],
      min_engine_version: [1, 26, 50],
    },
    modules: [{
      type: 'data',
      uuid: uuid.module,
      version: [1, 0, 0],
    }],
    metadata: { authors: ['McTerrain'], license: 'MIT' },
  };
  await saveJson('', 'manifest.json', manifest);
  await makeFeatures();
  await makeFeatureRules();
  for (const [filename, loot] of Object.entries(lootTables)) {
    await saveJson('loot_tables/chests/mcterrain', filename, loot);
  }
  await writeFile(path.join(BP, 'structures/mcterrain/old_mine_gallery.mcstructure'), await makeGallery());
  await writeFile(path.join(BP, 'structures/mcterrain/geode_survey_room.mcstructure'), await makeSurveyRoom());
  return BP;
}
