const HEX = /^#[a-f\d]{6}$/i;
const LUMA = [0.2126, 0.7152, 0.0722];

export function colour(value, field = "颜色") {
  if (typeof value !== "string" || !HEX.test(value)) {
    throw new Error(field + "需要完整的六位颜色值。");
  }
  return value.toLowerCase();
}

export function readRGB(input) {
  const hex = colour(input);
  return [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
}

export function toHex(rgb) {
  return "#" + rgb.map(channel => {
    return Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0");
  }).join("");
}

function linear(byte) {
  const normalized = byte / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function fromLinear(value) {
  const inside = Math.max(0, Math.min(1, value));
  const therefore = inside <= .0031308 ? inside * 12.92 : 1.055 * inside ** (1 / 2.4) - .055;
  return therefore * 255;
}

export function brightness(hex) {
  return readRGB(hex).map(linear).reduce((value, light, index) => value + light * LUMA[index], 0);
}

export function contrast(paper, image) {
  const a = brightness(paper);
  const b = brightness(image);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function blend(paper, ink, alpha) {
  if (typeof alpha !== "number" || !Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
    throw new Error("墨层透明度应为 0 至 1。");
  }
  const ground = readRGB(paper).map(linear);
  const paint = readRGB(ink).map(linear);
  const combined = ground.map((value, index) => value * (1 - alpha) + alpha * paint[index]);
  return toHex(combined.map(fromLinear));
}

export function readable(background) {
  const dark = contrast("#202827", background);
  const light = contrast("#ffffff", background);
  return dark >= light ? "#202827" : "#ffffff";
}

