const messages = [
  "Một bó hoa nhỏ dành cho một người thật đặc biệt.",
  "Chúc bạn luôn có thật nhiều lý do để mỉm cười.",
  "Mong ngày nào của bạn cũng dịu dàng như một cánh hoa.",
  "Gửi bạn một chút rực rỡ cho cả những ngày bình thường.",
];

const canvas = document.querySelector("#bouquet");
const context = canvas.getContext("2d");
const title = document.querySelector("#dedication");
const loading = document.querySelector("#loading");
const message = document.querySelector("#message");
const announcement = document.querySelector("#announcement");
const toggle = document.querySelector("#toggle");
const next = document.querySelector("#next");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

const name = new URLSearchParams(location.search).get("ten")?.trim();
if (name) {
  title.textContent = "Dành tặng " + Array.from(name).slice(0, 50).join("");
  document.title = "Bó hoa " + title.textContent.toLowerCase();
}

const sparkles = Array.from({ length: 156 }, (_, index) => ({
  x: Math.random(),
  y: Math.random(),
  phase: Math.random() * Math.PI * 2,
  speed: 0.009 + Math.random() * 0.018,
  glyph: index % 8 === 0 ? "♥" : [".", ".", "+", "*"][index % 4],
}));

const state = {
  playing: !reduceMotion.matches,
  angle: 0.18,
  speed: 0.59,
  direction: 1,
  zoom: 1,
  elapsed: 0,
  messageAge: 0,
  messageIndex: 0,
};

let model;
let view;
let animation = 0;
let lastFrame = 0;

function decodeScene(buffer) {
  const data = new DataView(buffer);
  if (data.byteLength < 10 || data.getUint32(0, false) !== 0x41464231) {
    throw new Error("Invalid bouquet scene header");
  }
  const paletteSize = data.getUint8(4);
  const glyphCount = data.getUint8(5);
  const count = data.getUint32(6, true);
  const glyphStart = 10 + paletteSize * 3;
  let cursor = glyphStart + glyphCount;
  if (!count || !paletteSize || !glyphCount || buffer.byteLength !== cursor + count * 8) {
    throw new Error("Incomplete bouquet scene");
  }

  const palette = Array.from({ length: paletteSize }, (_, index) => {
    const rgb = new Uint8Array(buffer, 10 + index * 3, 3);
    return "rgb(" + rgb.join(",") + ")";
  });
  const glyphs = Array.from(new Uint8Array(buffer, glyphStart, glyphCount), code =>
    String.fromCharCode(code)
  );
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const z = new Float32Array(count);
  const glyph = new Uint8Array(count);
  const color = new Uint8Array(count);

  for (let point = 0; point < count; point += 1, cursor += 8) {
    x[point] = data.getInt16(cursor, true) / 2048;
    y[point] = data.getInt16(cursor + 2, true) / 2048;
    z[point] = data.getInt16(cursor + 4, true) / 2048;
    glyph[point] = data.getUint8(cursor + 6);
    color[point] = data.getUint8(cursor + 7);
  }
  return { count, x, y, z, glyph, color, palette, glyphs };
}

function resize() {
  const bounds = canvas.getBoundingClientRect();
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);
  if (!width || !height) return;

  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const fit = Math.min(width * 0.86 / 4.4, height * 0.88 / 4.65, 160);
  const fontSize = Math.min(10, Math.max(5, fit * 0.065));
  const cellWidth = fontSize * 0.67;
  const cellHeight = fontSize * 1.14;
  const columns = Math.ceil(width / cellWidth);
  const rows = Math.ceil(height / cellHeight);
  view = {
    width, height, fit, fontSize, cellWidth, cellHeight, columns, rows,
    nearest: new Float32Array(columns * rows),
    surface: new Int32Array(columns * rows),
  };
  paint();
}

function paint() {
  if (!model || !view) return;
  const { width, height, fit, fontSize, cellWidth, cellHeight, columns, rows, nearest, surface } = view;
  const { count, x, y, z, glyph, color, palette, glyphs } = model;
  context.clearRect(0, 0, width, height);

  context.font = Math.max(8, fontSize) + "px Consolas, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";

  const sparkleCount = Math.min(sparkles.length, Math.round(36 + width * height / 6500));
  for (let index = 0; index < sparkleCount; index += 1) {
    const star = sparkles[index];
    const phase = state.elapsed * 0.78 + star.phase;
    const sx = (1 + star.x + 0.018 * Math.sin(phase) + state.elapsed * star.speed * 0.22) % 1;
    const sy = (1 + star.y - (state.elapsed * star.speed % 1)) % 1;
    context.globalAlpha = 0.24 + 0.34 * (1 + Math.sin(phase * 2)) / 2;
    context.fillStyle = star.glyph === "♥" ? "#f784ad" : "#e1d6df";
    context.fillText(star.glyph, sx * width, sy * height);
  }
  context.globalAlpha = 1;

  nearest.fill(-Infinity);
  surface.fill(-1);
  const sine = Math.sin(state.angle);
  const cosine = Math.cos(state.angle);
  const scale = fit * state.zoom;
  const centerX = width * 0.5;
  const centerY = height * 0.52;

  for (let point = 0; point < count; point += 1) {
    const viewX = x[point] * cosine + z[point] * sine;
    const rotatedZ = z[point] * cosine - x[point] * sine;
    const viewY = 0.9916 * y[point] - 0.1294 * rotatedZ;
    const depth = 0.9916 * rotatedZ + 0.1294 * y[point];
    const perspective = 10 * scale / (10 - depth);
    const column = Math.floor((centerX + viewX * perspective) / cellWidth);
    const row = Math.floor((centerY - viewY * perspective) / cellHeight);
    if (column < 0 || column >= columns || row < 0 || row >= rows) continue;
    const cell = row * columns + column;
    if (depth > nearest[cell]) {
      nearest[cell] = depth;
      surface[cell] = point;
    }
  }

  context.font = fontSize + "px Consolas, monospace";
  let currentColor = -1;
  for (let cell = 0; cell < surface.length; cell += 1) {
    const point = surface[cell];
    if (point < 0) continue;
    if (color[point] !== currentColor) {
      currentColor = color[point];
      context.fillStyle = palette[currentColor];
    }
    context.fillText(
      glyphs[glyph[point]], (cell % columns + 0.5) * cellWidth,
      (Math.floor(cell / columns) + 0.5) * cellHeight,
    );
  }
}

function updateCaption(showFull = false) {
  const sentence = messages[state.messageIndex];
  const characters = Math.max(1, Math.floor(state.messageAge * 27));
  const text = showFull ? sentence : sentence.slice(0, characters);
  if (message.textContent !== text) message.textContent = text;
}

function nextMessage() {
  state.messageIndex = (state.messageIndex + 1) % messages.length;
  state.messageAge = 0;
  announcement.textContent = messages[state.messageIndex];
  updateCaption(!state.playing);
}

function tick(now) {
  if (!state.playing) return;
  animation = requestAnimationFrame(tick);
  const delta = (now - lastFrame) / 1000;
  if (delta < 1 / 34) return;
  lastFrame = now;
  const dt = Math.min(delta, 0.10);
  state.angle += state.speed * state.direction * dt;
  state.elapsed += dt;
  state.messageAge += dt;
  if (state.messageAge >= 6.3) nextMessage();
  updateCaption();
  paint();
}

function setPlaying(playing) {
  state.playing = playing;
  toggle.textContent = playing ? "Tạm dừng" : "Tiếp tục";
  cancelAnimationFrame(animation);
  if (playing) {
    lastFrame = performance.now();
    animation = requestAnimationFrame(tick);
  } else {
    updateCaption(true);
  }
}

async function openBouquet() {
  try {
    if (!context) throw new Error("Canvas not available");
    const response = await fetch("./scene.bin");
    if (!response.ok) throw new Error("Bouquet scene HTTP " + response.status);
    model = decodeScene(await response.arrayBuffer());
    loading.hidden = true;
    toggle.disabled = false;
    next.disabled = false;
    resize();
    new ResizeObserver(resize).observe(canvas);
    setPlaying(state.playing);
    toggle.addEventListener("click", () => setPlaying(!state.playing));
    next.addEventListener("click", nextMessage);
    reduceMotion.addEventListener("change", event => {
      if (event.matches) setPlaying(false);
    });
    document.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === " " && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        setPlaying(!state.playing);
      } else if (key === "n") {
        nextMessage();
      } else if (key === "r") {
        state.direction *= -1;
      } else if (key === "+" || key === "=") {
        state.speed = Math.min(2.7, state.speed * 1.25);
      } else if (key === "-") {
        state.speed = Math.max(0.1, state.speed / 1.25);
      } else if (key === "z" || key === "x") {
        state.zoom = Math.min(1.45, Math.max(0.62, state.zoom * (key === "z" ? 1.1 : 1 / 1.1)));
        paint();
      }
    });
  } catch (error) {
    loading.hidden = false;
    loading.textContent = "Chưa tải được bó hoa. Bạn thử tải lại trang nhé.";
    console.error(error);
  }
}

openBouquet();
