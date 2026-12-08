import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

import {inspectBoard} from "../public/analysis/inspection.js";
import {summarizeProof} from "../public/analysis/proof-metrics.js";
import {blend} from "../public/materials/colour.js";
import {addRecipe, getLibrary, removeRecipe} from "../public/materials/palette-library.js";
import {recipe, recipes} from "../public/materials/recipes.js";
import {chooseVariants, variationModel} from "../public/materials/variation.js";
import {readBoard} from "../public/model/board.js";
import {recordRun} from "../public/model/print-run.js";
import {buildArtifact, pathsFor} from "../public/output/artifacts.js";
import {stripLayout, stripSVG, variationsCSV} from "../public/output/proof-strip.js";
import {generateSwatch, printableRun} from "../public/output/run-sheet.js";
import {RunDesk, importRun} from "../public/workspace/run-desk.js";

const demo = key => readBoard(JSON.parse(readFileSync(new URL("../public/samples/" + key + ".json", import.meta.url), "utf8")));
const time = () => new Date("2025-05-03T13:00:00Z");

function memory() {
  const data = new Map();
  return {getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value)};
}

test("proof pigment uses the native opening vectors and leaves support decisions intact", () => {
  const board = demo("loose");
  const plain = generateSwatch(board, recipes[0]);
  const layout = pathsFor(board);
  assert.ok(plain.includes(layout.opening));
  assert.doesNotMatch(plain, /data-shape="bridge"/);
  assert.match(generateSwatch(board, recipes[0], true), /data-shape="detached"/);
  assert.equal(inspectBoard(board).canCut, false);
  assert.throws(() => buildArtifact(board, "cut"), /悬空/);
  assert.equal(summarizeProof(demo("bridged"), recipes[1]).dimensions.bridgeMm2, 20);
});

test("layer order changes coating while the underlying paper and dimensions stay stable", () => {
  const reversed = recipe({...recipes[1], passes: [...recipes[1].passes].reverse()});
  const board = demo("bridged");
  const left = summarizeProof(board, recipes[1]);
  const right = summarizeProof(board, reversed);
  assert.notEqual(left.palette.final, right.palette.final);
  assert.deepEqual(left.dimensions, right.dimensions);
  assert.equal(blend("#111122", "#ffff00", 0), "#111122");
  assert.equal(blend("#111122", "#ffff00", 1), "#ffff00");
});

test("archival marks and earlier board contents survive reopen and duplicate import", () => {
  const storage = memory();
  const active = new RunDesk(storage, time, () => "demo-id");
  const record = active.add(demo("loose"), recipes[0]);
  const other = new RunDesk(storage, time, () => "second-id");
  const updated = active.update(record.id, {status: "repeat", comment: "Use fewer passes"});
  assert.throws(() => other.update(record.id, {status: "approved", comment: ""}), /重读/);
  const reread = new RunDesk(storage, time);
  assert.deepEqual(reread.get(record.id), updated);
  const incoming = importRun(JSON.stringify(updated));
  assert.equal(reread.receive(incoming).seen, true);
  assert.equal(reread.state.list.length, 1);
  assert.match(printableRun(incoming, true), /Use fewer passes/);
  assert.match(printableRun(incoming, true), /viewBox="0 0 28 20"/);
});

test("limited variation produces actual independent samples and a true sized strip", () => {
  const board = demo("bridged");
  const model = variationModel(recipes[1], [10, 7], 2);
  assert.equal(model.scenarios.length, 9);
  assert.equal(model.center.nominal, true);
  assert.ok(model.lowest.ratio <= model.center.ratio && model.highest.ratio >= model.center.ratio);
  const spec = {size: "a4", columns: "double"};
  const rows = chooseVariants(model, 3, "balanced");
  const svg = stripSVG(board, model, rows, spec);
  assert.match(svg, /width="210mm" height="297mm"/);
  assert.equal((svg.match(/data-variant=/g) || []).length, 3);
  assert.ok(stripLayout(board, spec).capacity >= 3);
  assert.match(variationsCSV(board, model), /纸色.*覆盖/);
});

test("named recipes can be recalled independently and reject normalized duplicate names", () => {
  const storage = memory();
  addRecipe(storage, "blue setup", recipes[1]);
  assert.deepEqual(getLibrary(storage)[0].recipe, recipes[1]);
  assert.throws(() => addRecipe(storage, "BLUE SETUP", recipes[0]), /存在/);
  removeRecipe(storage, "blue setup");
  assert.equal(getLibrary(storage).length, 0);
});

test("printable proof escapes names and references the captured native geometry", () => {
  const input = demo("bridged");
  const board = readBoard({...input, title: "A < B"});
  const record = recordRun("paper-a", board, recipes[0], time());
  const text = printableRun(record);
  assert.match(text, /A &lt; B/);
  assert.doesNotMatch(text, /A < B/);
  assert.ok(text.includes(pathsFor(board).opening));
});

