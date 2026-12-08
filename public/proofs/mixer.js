import {difference, summarizeProof} from "../analysis/proof-metrics.js";
import {MAX_PASSES, recipe, recipes} from "../materials/recipes.js";
import {generateSwatch} from "../output/run-sheet.js";
import {nameFor} from "../workspace/proof-preferences.js";
import {action, choices, decimals, download, field, id, node, paintCode, pairList, table} from "./components.js";

function showFootprint(summary) {
  const {dimensions: d, inspection: i, palette} = summary;
  const mm = d.dimension;
  return pairList([
    ["纸幅", `${decimals(mm.width)} × ${decimals(mm.height)} mm`],
    ["实际开口", `${decimals(d.openMm2)} mm² · 纸幅 ${decimals(d.coverage)}%`],
    ["留桥缺口", decimals(d.bridgeMm2) + " mm²"],
    ["纸底色", paintCode(palette.paper, palette.paperText)],
    ["最终混合色", paintCode(palette.final, palette.text)],
    ["纸墨对比", palette.separation.toFixed(2) + " : 1"],
    ["原版支撑", i.canCut ? "可发普通裁版" : i.detached ? i.detached + " 片悬空" : "未形成开口"],
  ]);
}

function makeInput(kind, role, value, options = {}) {
  const input = node("input");
  input.type = kind;
  input.dataset.role = role;
  input.value = value;
  Object.assign(input, options);
  return input;
}

export class Mixer {
  constructor(root, name, setup, notify, trigger, save) {
    this.root = root;
    this.notify = notify;
    this.trigger = trigger;
    this.save = save;
    root.append(id("recipe").content.cloneNode(true));
    root.querySelector("h3").textContent = name;
    this.form = root.querySelector("form");
    this.rows = root.querySelector(".passes");
    this.addButton = root.querySelector(".add-layer");
    this.preview = root.querySelector(".swatch");
    this.metrics = root.querySelector(".proof-metrics");
    this.stages = root.querySelector(".pass-report");
    const preset = this.form.elements.preset;
    choices(preset, recipes.map((item, i) => [String(i), item.label]));
    root.querySelector(".use-preset").addEventListener("click", () => {
      this.setRecipe(recipes[Number(preset.value)]);
      this.apply();
    });
    root.querySelector(".export-swatch").addEventListener("click", () => this.export());
    root.querySelector(".keep-run").addEventListener("click", () => this.archive());
    this.addButton.addEventListener("click", () => this.addLayer());
    this.form.addEventListener("submit", event => {
      event.preventDefault();
      this.apply();
    });
    this.setRecipe(setup);
  }

  setRecipe(setup) {
    const safe = recipe(setup);
    const inputs = this.form.elements;
    inputs.label.value = safe.label;
    inputs.stock.value = safe.stock;
    inputs.paper.value = safe.paper;
    inputs.notes.value = safe.notes;
    this.rows.replaceChildren();
    for (const pass of safe.passes) this.addLayer(pass);
    this.applied = safe;
    this.currentPass = null;
  }

  addLayer(pass = {label: "", ink: "#334034", cover: 55}) {
    if (this.rows.children.length >= MAX_PASSES) return;
    const row = node("li");
    const inputs = node("div", undefined, "bar");
    const label = makeInput("text", "label", pass.label, {maxLength: 28, required: true});
    const colour = makeInput("color", "ink", pass.ink);
    const cover = makeInput("number", "cover", pass.cover, {min: 1, max: 100, step: 1, required: true});
    inputs.append(field("墨层", label), field("墨色", colour), field("覆盖 %", cover));
    const moves = node("div", undefined, "bar");
    const up = action("前移", () => this.moveLayer(row, -1));
    const down = action("后移", () => this.moveLayer(row, 1));
    const remove = action("移除墨层", () => {
      if (this.rows.children.length > 1) row.remove();
      this.buttonStates();
    });
    up.dataset.order = "up";
    down.dataset.order = "down";
    remove.dataset.order = "remove";
    moves.append(up, down, remove);
    row.append(inputs, moves);
    this.rows.append(row);
    this.buttonStates();
  }

  moveLayer(row, direction) {
    if (direction < 0 && row.previousElementSibling) this.rows.insertBefore(row, row.previousElementSibling);
    if (direction > 0 && row.nextElementSibling) this.rows.insertBefore(row.nextElementSibling, row);
    this.buttonStates();
  }

  buttonStates() {
    const size = this.rows.children.length;
    this.addButton.disabled = size >= MAX_PASSES;
    [...this.rows.children].forEach((item, i) => {
      item.querySelector('[data-order="up"]').disabled = i === 0;
      item.querySelector('[data-order="down"]').disabled = i + 1 === size;
      item.querySelector('[data-order="remove"]').disabled = size <= 1;
    });
  }

  read() {
    const fields = this.form.elements;
    const passes = [...this.rows.children].map(row => ({
      label: row.querySelector('[data-role="label"]').value,
      ink: row.querySelector('[data-role="ink"]').value,
      cover: row.querySelector('[data-role="cover"]').valueAsNumber,
    }));
    return recipe({label: fields.label.value, stock: fields.stock.value, paper: fields.paper.value,
                   notes: fields.notes.value, passes});
  }

  apply() {
    try {
      this.applied = this.read();
      this.currentPass = null;
      this.trigger();
      this.notify("已按更新的纸材和墨层显示试色。");
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  setBoard(board, overlay) {
    this.board = board;
    this.overlay = overlay;
    this.summary = summarizeProof(board, this.applied);
    this.paint();
  }

  paint() {
    this.preview.replaceChildren();
    const caption = this.currentPass === null ? "全部叠墨后的试刷" : "刷至第 " + (this.currentPass + 1) + " 层";
    this.preview.append(node("figcaption", caption));
    const picture = node("div");
    picture.innerHTML = generateSwatch(this.board, this.applied, this.overlay, this.currentPass);
    this.preview.append(picture);
    this.metrics.replaceChildren(showFootprint(this.summary));
    const steps = this.summary.palette.steps.map((pass, i) => {
      const button = action((i + 1) + " · " + pass.label, () => {
        this.currentPass = this.currentPass === i ? null : i;
        this.paint();
      });
      button.setAttribute("aria-pressed", String(this.currentPass === i));
      return [button, pass.cover + "%", paintCode(pass.after, pass.writing), pass.separation.toFixed(2)];
    });
    this.stages.replaceChildren(table(["工序", "覆盖比例", "混合色", "纸墨对比"], steps, "墨层顺序"));
  }

  export() {
    const image = generateSwatch(this.board, this.applied, this.overlay, this.currentPass);
    const label = this.board.title + "-" + this.applied.label;
    download(image, nameFor(label, this.currentPass === null ? "-proof.svg" : `-layer-${this.currentPass + 1}.svg`),
      "image/svg+xml");
    this.notify("已下载当前显示的试色 SVG。");
  }

  archive() {
    this.save(this.board, this.applied);
  }
}

export function comparison(left, right) {
  const delta = difference(left.summary, right.summary);
  const ratio = delta.contrast > 0 ? "+" + delta.contrast.toFixed(2) : delta.contrast.toFixed(2);
  return pairList([
    ["两张纸样", `${left.applied.label} / ${right.applied.label}`],
    ["纸墨对比之差", `${ratio}（右侧减左侧）`],
    ["真实开口面积", delta.unchangedFootprint ? "同一纸样，物理开口和留桥面积一致" : "数字随各自作业纸样变化"],
  ]);
}

