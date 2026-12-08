import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { readBoard } from '../public/model/board.js';
import { buildArtifact } from '../public/output/artifacts.js';
import {
  MASK_FORMAT,
  MaskReleaseError,
  defaultMaskSet,
  planTrial,
  readMaskSet,
  serialiseMaskSet,
  assertMaskSetReleasable,
} from '../public/model/masks.js';
import { buildMaskContourSVG, buildMaskSetSVG, cellRectPath } from '../public/output/mask-artifacts.js';

function sample(key) {
  const file = new URL('../public/samples/' + key + '.json', import.meta.url);
  return readBoard(JSON.parse(readFileSync(file, 'utf8')));
}

function board(rows, pitchMm = 2) {
  return readBoard({ format: 'stencilgap/1', title: '遮片语义测试稿', pitchMm, rows });
}

function maskSet({ a = [], b = [], required = [], aEnabled = true, bEnabled = true } = {}) {
  return readMaskSet({
    format: MASK_FORMAT,
    masks: [
      { id: 'a', name: '遮片 A', enabled: aEnabled, cells: a },
      { id: 'b', name: '遮片 B', enabled: bEnabled, cells: b },
    ],
    required,
  });
}

// 7×7，内圈 5×5 全是开口（25 格），外圈固定纸边。
const fullInterior = board([
  '.......',
  '.ooooo.',
  '.ooooo.',
  '.ooooo.',
  '.ooooo.',
  '.ooooo.',
  '.......',
]);
const idx = (b, x, y) => y * b.width + x;

test('两片可分别启用，重叠遮住的开口并集只算一次', () => {
  const aCells = [idx(fullInterior, 1, 1), idx(fullInterior, 2, 1), idx(fullInterior, 1, 2)];
  const bCells = [idx(fullInterior, 2, 1), idx(fullInterior, 3, 1), idx(fullInterior, 2, 2)];
  const set = maskSet({ a: aCells, b: bCells, required: [idx(fullInterior, 2, 1)] });

  const both = planTrial(fullInterior, set);
  assert.equal(both.originalOpeningCount, 25);
  assert.deepEqual(both.overlapOpeningCells, [idx(fullInterior, 2, 1)]);
  assert.equal(both.overlapOpeningCount, 1);
  // A 盖 3、B 盖 3，其中 1 格重叠 -> 并集 5，而不是 6。
  assert.equal(both.coveredOpeningCount, 5);
  assert.equal(both.exposedOpeningCount, 20);
  assert.equal(both.pieces.a.openingCount, 3);
  assert.equal(both.pieces.b.openingCount, 3);

  const onlyA = planTrial(fullInterior, maskSet({ a: aCells, b: bCells, bEnabled: false }));
  assert.equal(onlyA.coveredOpeningCount, 3);
  assert.equal(onlyA.overlapOpeningCount, 0);
  assert.deepEqual(onlyA.enabledIds, ['a']);

  const none = planTrial(fullInterior, maskSet({ a: aCells, b: bCells, aEnabled: false, bEnabled: false }));
  assert.equal(none.coveredOpeningCount, 0);
  assert.equal(none.exposedOpeningCount, 25);
  assert.deepEqual(none.enabledIds, []);
});

test('遮片盖住纸和桥都不减少原稿开口量', () => {
  // 8×6：第 2 行有 2 开口 + 3 桥 + 1 纸；第 3 行有 4 开口。
  const mixed = board([
    '........',
    '.oobbb..',
    '.oooo...',
    '........',
    '........',
    '........',
  ], 1);
  const aCells = [
    idx(mixed, 1, 1), idx(mixed, 2, 1),
    idx(mixed, 3, 1), idx(mixed, 4, 1), idx(mixed, 5, 1), idx(mixed, 6, 1),
    idx(mixed, 1, 2), idx(mixed, 2, 2),
  ];
  const plan = planTrial(mixed, maskSet({ a: aCells, b: [], bEnabled: false }));
  assert.equal(plan.originalOpeningCount, 6);
  assert.equal(plan.pieces.a.openingCount, 4);
  assert.equal(plan.pieces.a.bridgeCount, 3);
  assert.equal(plan.pieces.a.paperCount, 1);
  assert.equal(plan.maskedBridgeCount, 3);
  assert.equal(plan.maskedPaperCount, 1);
  // 开口量只按被盖的 o 格减少 4；压纸/压桥的 4 格不参与扣减。
  assert.equal(plan.coveredOpeningCount, 4);
  assert.equal(plan.exposedOpeningCount, 2);
  assert.equal(plan.openingMm2, 6);
  assert.equal(plan.coveredOpeningMm2, 4);
});

test('必印格被盖时报告位置和挡住它的全部遮片，并在修正前停发', () => {
  const must = idx(fullInterior, 2, 1); // 第 2 行第 3 列，两片重叠
  const aCells = [must, idx(fullInterior, 1, 1)];
  const bCells = [must, idx(fullInterior, 3, 1)];
  const blocked = maskSet({ a: aCells, b: bCells, required: [must] });
  const plan = planTrial(fullInterior, blocked);
  assert.equal(plan.ok, false);
  assert.equal(plan.violations.length, 1);
  const violation = plan.violations[0];
  assert.equal(violation.row, 2);
  assert.equal(violation.col, 3);
  assert.equal(violation.mmX, 4);
  assert.equal(violation.mmY, 2);
  assert.deepEqual(violation.masks, ['a', 'b']);
  assert.deepEqual(violation.maskNames, ['遮片 A', '遮片 B']);

  assert.throws(() => assertMaskSetReleasable(fullInterior, blocked), error => {
    assert.ok(error instanceof MaskReleaseError);
    assert.match(error.message, /第 2 行第 3 列/);
    assert.match(error.message, /遮片 A、遮片 B/);
    assert.match(error.message, /停发这组遮片/);
    assert.deepEqual(error.violations[0], violation);
    return true;
  });

  // 停用 B 后，挡住必印格的只剩 A，仍拦截并只列出 A。
  const stillBlocked = maskSet({ a: aCells, b: bCells, required: [must], bEnabled: false });
  const planB = planTrial(fullInterior, stillBlocked);
  assert.deepEqual(planB.violations[0].masks, ['a']);
  assert.throws(() => assertMaskSetReleasable(fullInterior, stillBlocked), /被 遮片 A 挡住/);

  // 修正方式一：把两片都移离必印格；方式二：取消必印标记。随后可发放。
  const fixedGeometry = maskSet({
    a: [idx(fullInterior, 1, 1)],
    b: [idx(fullInterior, 3, 1), idx(fullInterior, 2, 2)],
    required: [must],
  });
  const fixedPlan = assertMaskSetReleasable(fullInterior, fixedGeometry);
  assert.equal(fixedPlan.ok, true);
  const svg = buildMaskSetSVG(fullInterior, fixedGeometry, fixedPlan);
  assert.match(svg, /width="14mm" height="14mm" viewBox="0 0 7 7"/);
  assert.match(svg, /data-mask-id="a"[^>]*data-enabled="true"|data-mask-id="a" data-enabled="true"/);
  assert.match(svg, /data-mask-id="b" data-enabled="true"/);
  assert.match(svg, /id="must-print-cells"/);

  const clearedRequired = maskSet({ a: aCells, b: bCells, required: [] });
  assert.doesNotThrow(() => assertMaskSetReleasable(fullInterior, clearedRequired));
});

test('每片遮片可各自导出与裁版同比例的轮廓 SVG', () => {
  const pitchBoard = board([
    '.........',
    '.........',
    '.........',
    '.........',
    '.........',
    '.........',
  ], 2);
  // A 是横排两格：格坐标 (2,3)-(4,4)，片幅 2×1 格 = 4×2 mm。
  const set = readMaskSet({
    format: MASK_FORMAT,
    masks: [
      { id: 'a', enabled: true, cells: [idx(pitchBoard, 2, 3), idx(pitchBoard, 3, 3)] },
      { id: 'b', enabled: false, cells: [idx(pitchBoard, 5, 1)] },
    ],
    required: [],
  }, pitchBoard);

  const svgA = buildMaskContourSVG(pitchBoard, set.masks[0]);
  assert.match(svgA, /width="4mm" height="2mm" viewBox="0 0 2 1"/);
  assert.match(svgA, /data-pitch-mm="2"/);
  assert.match(svgA, /d="M2 3 L4 3 L4 4 L2 4 Z"/);
  assert.match(svgA, /遮片 A · 等比例轮廓/);

  const svgB = buildMaskContourSVG(pitchBoard, set.masks[1]);
  assert.match(svgB, /width="2mm" height="2mm" viewBox="0 0 1 1"/);
  assert.match(svgB, /d="M5 1 L6 1 L6 2 L5 2 Z"/);
  // 两片各自独立成文件，互不包含对方轮廓。
  assert.doesNotMatch(svgA, /data-mask-id="b"/);
  assert.doesNotMatch(svgB, /mask-contour[^>]*data-mask-id="a"/);

  assert.throws(() => buildMaskContourSVG(pitchBoard, { id: 'a', name: '空片', cells: [] }), /还没有轮廓/);
});

test('默认两片在三份样板和空白稿上都能通过发放门禁且计数自洽', () => {
  for (const key of ['loose', 'bridged', 'corner']) {
    const source = sample(key);
    const set = defaultMaskSet(source);
    const reread = readMaskSet(JSON.parse(serialiseMaskSet(set)), source);
    const plan = assertMaskSetReleasable(source, reread);
    assert.ok(plan.coveredOpeningCount <= plan.originalOpeningCount);
    assert.equal(plan.coveredOpeningCount + plan.exposedOpeningCount, plan.originalOpeningCount);
    const svg = buildMaskSetSVG(source, reread, plan);
    const mm = { loose: [56, 40], bridged: [56, 40], corner: [51, 51] }[key];
    assert.match(svg, new RegExp('width="' + mm[0] + 'mm" height="' + mm[1] + 'mm"'));
    assert.match(svg, /data-mask-id="a"/);
    assert.match(svg, /data-mask-id="b"/);
  }
  const empty = readBoard({ format: 'stencilgap/1', title: '空白', pitchMm: 2, rows: Array(18).fill('.'.repeat(24)) });
  const emptySet = defaultMaskSet(empty);
  const plan = assertMaskSetReleasable(empty, emptySet);
  assert.equal(plan.originalOpeningCount, 0);
  assert.equal(plan.coveredOpeningCount, 0);
  assert.equal(plan.maskedPaperCount > 0, true);
});

test('遮片层不改变普通裁版的原稿判定与输出', () => {
  const loose = sample('loose');
  const bridged = sample('bridged');
  const set = defaultMaskSet(loose);
  const before = JSON.stringify(loose.rows);
  planTrial(loose, set);
  assert.equal(JSON.stringify(loose.rows), before);

  // 待留桥稿即使配了遮片组，普通裁版仍按原稿拦截悬空。
  assert.throws(() => buildArtifact(loose, 'cut'), /悬空/);
  // 已留桥稿的普通裁版照旧发放，且输出里没有任何遮片内容。
  const cut = buildArtifact(bridged, 'cut');
  assert.match(cut, /width="56mm" height="40mm" viewBox="0 0 28 20"/);
  assert.doesNotMatch(cut, /mask|遮片/i);
  assert.match(cut, /id="openings"/);
  // 试刷 SVG（原稿视图）也不受遮片配置影响。
  const proof = buildArtifact(bridged, 'proof');
  assert.doesNotMatch(proof, /maskA|mask-blocked/);
});

test('遮片组 JSON 校验拒绝坏格式、重复标识和越界格号', () => {
  const source = sample('bridged');
  assert.throws(() => readMaskSet({ format: 'wrong', masks: [] }, source), /格式/);
  assert.throws(() => readMaskSet({
    format: MASK_FORMAT,
    masks: [
      { id: 'a', enabled: true, cells: [] },
      { id: 'a', enabled: true, cells: [] },
    ],
    required: [],
  }, source), /标识/);
  assert.throws(() => readMaskSet({
    format: MASK_FORMAT,
    masks: [
      { id: 'a', enabled: true, cells: [99999] },
      { id: 'b', enabled: true, cells: [] },
    ],
    required: [],
  }, source), /超出原纸幅/);
  assert.throws(() => readMaskSet({
    format: MASK_FORMAT,
    masks: [
      { id: 'a', enabled: 'yes', cells: [] },
      { id: 'b', enabled: true, cells: [] },
    ],
    required: [],
  }, source), /布尔值/);

  const set = defaultMaskSet(source);
  const roundTrip = readMaskSet(JSON.parse(serialiseMaskSet(set)), source);
  assert.deepEqual(roundTrip.masks.map(m => m.id), ['a', 'b']);
  assert.deepEqual(roundTrip.required, set.required);
});

test('cellRectPath 为每个格号生成单位矩形', () => {
  assert.equal(cellRectPath([0, 2], 3), 'M0 0h1v1h-1Z M2 0h1v1h-1Z');
});
