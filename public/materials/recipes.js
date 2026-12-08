import {blend, colour, contrast, readable} from "./colour.js";

export const MAX_PASSES = 6;

export function words(source, label, length, optional = false) {
  if (typeof source !== "string") {
    throw new Error(label + "须填写文字。");
  }
  const value = source.trim();
  if ((!optional && !value) || Array.from(value).length > length) {
    throw new Error(label + "最长为 " + length + " 字。");
  }
  if ([...value].some(character => {
    const code = character.charCodeAt(0);
    return code < 32 && character !== "\n" && character !== "\t";
  })) {
    throw new Error(label + "包含不可打印字符。");
  }
  return value;
}

export function recipe(input) {
  if (!input || typeof input !== "object") {
    throw new Error("请给出有效的试刷配方。");
  }
  const label = words(input.label, "配方名称", 38);
  const stock = words(input.stock, "纸材名称", 38);
  const paper = colour(input.paper, "纸色");
  const notes = words(input.notes ?? "", "调色说明", 180, true);
  if (!Array.isArray(input.passes) || !input.passes.length || input.passes.length > MAX_PASSES) {
    throw new Error("每张试刷需要 1 至 " + MAX_PASSES + " 层墨。");
  }
  const passes = input.passes.map(item => {
    if (!item || !Number.isInteger(item.cover) || item.cover < 1 || item.cover > 100) {
      throw new Error("各层的上墨强度须为 1 至 100 的整数。");
    }
    return {label: words(item.label, "墨层名称", 28), ink: colour(item.ink, "墨色"), cover: item.cover};
  });
  return {label, stock, paper, notes, passes};
}

export const recipes = [
  {
    label: "暖调单色",
    stock: "自然白卡纸",
    paper: "#f8f0dd",
    notes: "先以半覆盖试刷，再视需要加深。",
    passes: [{label: "暖黑", ink: "#26332b", cover: 84}],
  },
  {
    label: "冷纸叠墨",
    stock: "浅蓝纸",
    paper: "#d8e5ed",
    notes: "同一开口叠两色，保留两层顺序。",
    passes: [
      {label: "海蓝底", ink: "#273f68", cover: 73},
      {label: "冷紫罩层", ink: "#604069", cover: 44},
    ],
  },
  {
    label: "黄纸淡墨",
    stock: "素黄纸",
    paper: "#f0dfae",
    notes: "薄墨方案。留意试刷时纸和图案是否可分辨。",
    passes: [{label: "浅铜", ink: "#974b25", cover: 26}],
  },
].map(recipe);

export function composite(input) {
  const plan = recipe(input);
  let current = plan.paper;
  const steps = [];
  for (const pass of plan.passes) {
    const before = current;
    current = blend(current, pass.ink, pass.cover / 100);
    steps.push({
      ...pass, before, after: current, writing: readable(current),
      separation: contrast(plan.paper, current),
    });
  }
  return {
    paper: plan.paper, paperText: readable(plan.paper), steps,
    final: current, text: readable(current), separation: contrast(plan.paper, current),
  };
}

