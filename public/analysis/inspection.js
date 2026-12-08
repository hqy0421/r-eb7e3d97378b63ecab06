import { BRIDGE, INK, isRim, neighbourIndices } from '../model/board.js';

export function collectRegions(mask, width, height) {
  const seen = new Uint8Array(mask.length);
  const regions = [];
  for (let index = 0; index < mask.length; index++) {
    if (!mask[index] || seen[index]) continue;
    const cells = [index];
    seen[index] = 1;
    let rim = false;
    for (let cursor = 0; cursor < cells.length; cursor++) {
      const cell = cells[cursor];
      rim ||= isRim(width, height, cell % width, Math.floor(cell / width));
      for (const next of neighbourIndices(cell, width, height)) {
        if (!mask[next] || seen[next]) continue;
        seen[next] = 1;
        cells.push(next);
      }
    }
    regions.push({ cells, rim });
  }
  return regions;
}

export function inspectBoard(board) {
  const { width, height, rows } = board;
  const raw = rows.join('');
  const opening = new Uint8Array(raw.length);
  const solid = new Uint8Array(raw.length);
  const gaps = new Uint8Array(raw.length);
  let openCount = 0;
  let gapCount = 0;
  for (let i = 0; i < raw.length; i++) {
    opening[i] = raw[i] === INK ? 1 : 0;
    solid[i] = 1 - opening[i];
    gaps[i] = raw[i] === BRIDGE ? 1 : 0;
    openCount += opening[i];
    gapCount += gaps[i];
  }
  const islands = collectRegions(solid, width, height).filter(region => !region.rim);
  const gapRegions = collectRegions(gaps, width, height);
  return {
    opening, islands, gaps, gapRegions, openCount, gapCount,
    targetCount: openCount + gapCount, canCut: islands.length === 0 && openCount > 0
  };
}
