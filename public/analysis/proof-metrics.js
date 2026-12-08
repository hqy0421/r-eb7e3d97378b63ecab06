import {boardMm} from "../model/board.js";
import {inspectBoard} from "./inspection.js";
import {composite} from "../materials/recipes.js";

function round(value) {
  return Math.round(value * 100) / 100;
}

export function footprint(board, stats = inspectBoard(board)) {
  const one = board.pitchMm ** 2;
  const whole = board.width * board.height;
  return {
    dimension: boardMm(board), totalCells: whole,
    openMm2: round(stats.openCount * one),
    bridgeMm2: round(stats.gapCount * one),
    paperMm2: round((whole - stats.openCount) * one),
    plannedMm2: round(stats.targetCount * one),
    coverage: whole ? round(stats.openCount * 100 / whole) : 0,
    kept: stats.targetCount ? round(stats.openCount * 100 / stats.targetCount) : null,
  };
}

export function summarizeProof(board, setup) {
  const inspection = inspectBoard(board);
  const sample = composite(setup);
  const dimensions = footprint(board, inspection);
  return {
    source: board.title,
    inspection: {
      canCut: inspection.canCut, openingCount: inspection.openCount,
      bridgeCount: inspection.gapCount, detached: inspection.islands.length,
    },
    dimensions,
    palette: sample,
  };
}

export function difference(left, right) {
  const before = left.palette.separation;
  const after = right.palette.separation;
  const one = right.dimensions;
  const two = left.dimensions;
  return {
    contrast: round(after - before),
    opening: round(one.openMm2 - two.openMm2),
    bridge: round(one.bridgeMm2 - two.bridgeMm2),
    unchangedFootprint: right.source === left.source && one.openMm2 === two.openMm2 &&
      one.bridgeMm2 === two.bridgeMm2 && one.dimension.width === two.dimension.width &&
      one.dimension.height === two.dimension.height,
  };
}

