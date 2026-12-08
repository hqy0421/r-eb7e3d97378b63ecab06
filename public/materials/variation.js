import {contrast} from "./colour.js";
import {composite, recipe} from "./recipes.js";

export const VARIATION_MAX = 25;
const TARGET_MIN = 1;
const TARGET_MAX = 21;

function bounded(value, low, high, label, integer) {
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < low || value > high) {
    throw new Error(label + "需在 " + low + " 到 " + high + " 之间。");
  }
  return value;
}

export function variationSettings(tolerances, target, passCount) {
  if (!Array.isArray(tolerances) || tolerances.length !== passCount) {
    throw new Error("每道墨层都需要对应的覆盖变化。");
  }
  return {
    tolerances: tolerances.map((value, i) =>
      bounded(value, 0, VARIATION_MAX, "第 " + (i + 1) + " 层覆盖变化", true)),
    target: bounded(target, TARGET_MIN, TARGET_MAX, "最低纸墨对比", false),
  };
}

export function variationGrid(input, tolerances) {
  return input.passes.map((pass, i) => [...new Set([
    Math.max(1, pass.cover - tolerances[i]),
    pass.cover,
    Math.min(100, pass.cover + tolerances[i]),
  ])]);
}

function* cartesian(grid, position, choice) {
  if (position >= grid.length) {
    yield [...choice];
    return;
  }
  for (const value of grid[position]) {
    choice.push(value);
    yield* cartesian(grid, position + 1, choice);
    choice.pop();
  }
}

export function variationModel(input, tolerances, target) {
  const validated = recipe(input);
  const setting = variationSettings(tolerances, target, validated.passes.length);
  const nominal = validated.passes.map(pass => pass.cover);
  const grid = variationGrid(validated, setting.tolerances);
  const scenarios = [];
  let center = null;
  for (const selected of cartesian(grid, 0, [])) {
    const candidate = {
      ...validated, passes: validated.passes.map((pass, i) => ({...pass, cover: selected[i]})),
    };
    const rendered = composite(candidate);
    const row = {
      selected, candidate,
      drawing: rendered.final,
      text: rendered.text,
      ratio: contrast(candidate.paper, rendered.final),
      marked: rendered.separation >= setting.target,
      nominal: selected.every((value, i) => value === nominal[i]),
    };
    if (row.nominal) center = row;
    scenarios.push(row);
  }
  scenarios.sort((a, b) => a.ratio - b.ratio);
  return {
    settings: setting, grid,
    paper: validated.paper, plan: validated, scenarios, center,
    lowest: scenarios[0], highest: scenarios.at(-1),
    successful: scenarios.filter(row => row.marked).length,
  };
}

export function chooseVariants(scanned, take, mode) {
  const candidates = scanned.scenarios;
  if (mode === "failures") {
    return candidates.filter(row => !row.marked).slice(0, take);
  }
  if (mode === "nominal") return [scanned.center];
  if (mode === "balanced") {
    const key = row => row.selected.join(":");
    const rows = [scanned.center, scanned.lowest, scanned.highest, ...candidates];
    const picked = [...new Map(rows.map(row => [key(row), row])).values()];
    return picked.slice(0, take);
  }
  throw new Error("请选择要交付的试色组合。");
}

