import {recipe, words} from "./recipes.js";

export const LIBRARY_KEY = "stencilgap.palette-desk.v1";
const MAX_SAVED = 24;

function aliases(value) {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

function decodeLibrary(value) {
  if (value?.format !== 1 || !Array.isArray(value.items) || value.items.length > MAX_SAVED) {
    throw new Error("常用配方库内容无效。");
  }
  const items = value.items.map(item => ({
    name: words(item?.name, "收藏名", 42),
    recipe: recipe(item?.recipe),
  }));
  if (new Set(items.map(item => aliases(item.name))).size !== items.length) {
    throw new Error("常用配方有重复名称。");
  }
  return items;
}

export function getLibrary(storage) {
  const saved = storage.getItem(LIBRARY_KEY);
  if (saved === null) return [];
  try {
    return decodeLibrary(JSON.parse(saved));
  } catch (error) {
    throw new Error("常用配方无法读取：" + error.message);
  }
}

function save(storage, items) {
  const packed = {format: 1, items};
  decodeLibrary(packed);
  storage.setItem(LIBRARY_KEY, JSON.stringify(packed));
}

export function addRecipe(storage, name, input) {
  const clean = words(name, "收藏名", 42);
  const custom = {name: clean, recipe: recipe(input)};
  const items = getLibrary(storage);
  if (items.some(item => aliases(item.name) === aliases(clean))) {
    throw new Error("已存在这个收藏名，请另取一个名称。");
  }
  if (items.length >= MAX_SAVED) throw new Error("常用配方库最多保存 24 个方案。");
  save(storage, [...items, custom]);
  return custom;
}

export function removeRecipe(storage, name) {
  const old = getLibrary(storage);
  if (!old.some(item => item.name === name)) throw new Error("这份配方已移除。");
  save(storage, old.filter(item => item.name !== name));
}

