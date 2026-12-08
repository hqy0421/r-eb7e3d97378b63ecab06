import {readBoard} from "../model/board.js";
import {recipes} from "../materials/recipes.js";
import {compareCSV} from "../output/run-sheet.js";
import {FALLBACK_SAMPLE, nameFor, takeBoard} from "../workspace/proof-preferences.js";
import {restoreBoard} from "../workspace/session.js";
import {RunDesk} from "../workspace/run-desk.js";
import {ArchiveView} from "./archive.js";
import {download, id} from "./components.js";
import {comparison, Mixer} from "./mixer.js";
import {Presets} from "./presets.js";
import {VariationView} from "./variation.js";

const known = new Set(["loose", "bridged", "corner"]);
const sourceSelect = id("choose-board");
const openFile = id("read-board");
const overlay = id("overlay");
const panels = [...document.querySelectorAll("[data-pane]")];
const buttons = [...id("tabs").querySelectorAll("[data-view]")];
let board;
let ahead = 0;

function notify(value, fail = false) {
  const output = id("status");
  output.textContent = value;
  output.classList.toggle("error", fail);
}

function current(view) {
  for (const panel of panels) panel.hidden = panel.id !== view;
  for (const button of buttons) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function render() {
  if (!board) return;
  left.setBoard(board, overlay.checked);
  right.setBoard(board, overlay.checked);
  id("comparison").replaceChildren(comparison(left, right));
  variations.install();
}

function rework(record) {
  const incoming = readBoard(record.board);
  left.setRecipe(record.recipe);
  install(incoming);
  current("mix");
  notify("已按档案里的纸样及配方重新打开左侧。");
}

const archive = new ArchiveView(new RunDesk(localStorage), rework, notify);
const save = async (input, setup) => {
  await archive.keep(input, setup);
};
const left = new Mixer(id("side-a"), "左侧配方", recipes[0], notify, render, save);
const right = new Mixer(id("side-b"), "右侧配方", recipes[1], notify, render, save);
const variations = new VariationView(side => ({
  board,
  setup: side === "right" ? right.applied : left.applied,
}), notify);
new Presets(side => side === "right" ? right : left, notify);

function install(next) {
  board = next;
  id("work").hidden = false;
  const width = Number((board.width * board.pitchMm).toFixed(2));
  const height = Number((board.height * board.pitchMm).toFixed(2));
  id("current-board").textContent = `${board.title} · ${width} × ${height} mm`;
  render();
}

async function sample(key) {
  if (!known.has(key)) throw new Error("该样板不在工作台中。");
  const response = await fetch("/samples/" + key + ".json");
  if (!response.ok) throw new Error("未能读取示例稿。");
  return readBoard(await response.json());
}

async function chooseSample(event) {
  event.preventDefault();
  const token = ++ahead;
  const choice = sourceSelect.elements.board.value;
  try {
    const next = await sample(choice);
    if (token === ahead) {
      install(next);
      notify("已打开示例纸样。");
    }
  } catch (error) {
    if (token === ahead) notify(error.message, true);
  }
}

async function loadDraft(event) {
  event.preventDefault();
  const token = ++ahead;
  const draft = openFile.elements.file.files[0];
  if (!draft) return;
  event.submitter.disabled = true;
  try {
    if (draft.size > 64 * 1024) throw new Error("稿件不得超过 64 KiB。");
    const opened = readBoard(JSON.parse(await draft.text()));
    if (token === ahead) {
      install(opened);
      openFile.reset();
      notify("正在给这份稿件试色，原文件保持可编辑。");
    }
  } catch (error) {
    if (token === ahead) notify(error instanceof SyntaxError ? "文件不是正确的 JSON。" : error.message, true);
  } finally {
    event.submitter.disabled = false;
  }
}

async function start() {
  current("mix");
  archive.draw();
  const token = ++ahead;
  try {
    let incoming = takeBoard(sessionStorage);
    if (!incoming) {
      const example = await sample(FALLBACK_SAMPLE);
      incoming = restoreBoard(localStorage, example).board;
    }
    if (token === ahead) {
      install(incoming);
      if (archive.state.warning) notify(archive.state.warning, true);
    }
  } catch (error) {
    if (token === ahead) notify("无法读取原稿。" + error.message, true);
  }
}

sourceSelect.addEventListener("submit", chooseSample);
openFile.addEventListener("submit", loadDraft);
overlay.addEventListener("change", render);
for (const button of buttons) button.addEventListener("click", () => current(button.dataset.view));
id("proof-mode").addEventListener("change", event => {
  for (const item of [left, right]) {
    item.root.hidden = event.target.value !== "both" && item.root.id !== event.target.value;
  }
});
id("compare-download").addEventListener("click", () => {
  if (!board) return;
  const report = compareCSV(board, [left.applied, right.applied]);
  download(report, nameFor(board.title, "-comparison.csv"), "text/csv;charset=utf-8");
  notify("已下载两种配方在这份格稿上的对照。");
});
start();

