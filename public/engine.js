import { FILES, LANG } from "./config.js";

const CACHE = "speech-model";

async function store() {
  try { return await caches.open(CACHE); } catch { return null; }
}

export async function isDownloaded() {
  const c = await store();
  if (!c) return false;
  return (await Promise.all(Object.values(FILES).map(f => c.match(f.url)))).every(Boolean);
}

async function fetchFile(f, cache, onBytes) {
  let blob = await (await cache?.match(f.url))?.blob();
  if (blob) onBytes(f.bytes);
  else {
    const r = await fetch(f.url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const reader = r.body.getReader(), parts = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      onBytes(value.length);
    }
    blob = new Blob(parts);
    if (blob.size !== f.bytes) throw new Error(`expected ${f.bytes} bytes, got ${blob.size}`);
    try { await cache?.put(f.url, new Response(blob)); } catch {}
  }
  return new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

async function forgetOld(cache) {
  const keep = new Set(Object.values(FILES).map(f => f.url));
  for (const r of await cache?.keys() ?? []) if (!keep.has(r.url)) await cache.delete(r);
}

const coded = (code, cause) => Object.assign(new Error(code, { cause }), { code });

export async function load({ onProgress, onLoaded }) {
  if (typeof WebAssembly !== "object" || typeof DecompressionStream !== "function" || typeof AudioWorkletNode !== "function") throw coded("eBrowser");
  const cache = await store(), total = Object.values(FILES).reduce((s, f) => s + f.bytes, 0);
  let got = 0, files;
  try {
    const add = n => onProgress(got += n, total);
    files = Object.fromEntries(await Promise.all(Object.entries(FILES).map(async ([k, f]) => [k, await fetchFile(f, cache, add)])));
  } catch (err) { throw coded("eDownload", err); }
  forgetOld(cache).catch(() => {});
  onLoaded();

  const threads = self.crossOriginIsolated && typeof SharedArrayBuffer === "function" ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const worker = new Worker("engine/worker.js");
  await new Promise((resolve, reject) => {
    worker.onmessage = ({ data: m }) => m.type === "ready" ? resolve() : reject(coded(m.text === "unsupported-browser" ? "eBrowser" : "eEngine", m.text));
    worker.onerror = e => reject(coded("eEngine", e.message));
    worker.postMessage({ type: "init", ...files, lang: LANG, threads }, Object.values(files).map(f => f.buffer));
  });
  return worker;
}

export async function openMic(raw, onAudio) {
  const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  let stream, ctx;
  const close = () => { stream?.getTracks().forEach(t => t.stop()); if (ctx?.state !== "closed") ctx?.close(); };
  try {
    ctx = new AudioContext();  // must come before any await, or Safari blocks it
    stream = await navigator.mediaDevices.getUserMedia({ audio: raw ? plain : true });
    await ctx.audioWorklet.addModule("engine/mic.js");
    const node = new AudioWorkletNode(ctx, "mic");
    node.port.onmessage = ev => onAudio(ev.data);
    ctx.createMediaStreamSource(stream).connect(node);
    if (ctx.state !== "running") await ctx.resume();
    return { close };
  } catch (err) {
    close();
    throw coded({ NotAllowedError: "eMicDenied", SecurityError: "eMicDenied", NotFoundError: "eMicMissing" }[err.name] || "eMic", err);
  }
}

export async function decode(file) {
  try {
    // Decoding straight to 16 kHz keeps memory down on long files.
    const buf = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer());
    const out = buf.getChannelData(0).slice(), n = buf.numberOfChannels;
    for (let c = 1; c < n; c++) { const d = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i]; }
    if (n > 1) for (let i = 0; i < out.length; i++) out[i] /= n;
    if (!out.length) throw new Error("empty");
    return out;
  } catch (err) { throw coded("eFile", err); }
}

export function wav(pieces) {
  const n = pieces.reduce((s, p) => s + p.length, 0), v = new DataView(new ArrayBuffer(44 + 2 * n));
  const text = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + 2 * n, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, 2 * n, true);
  let o = 44;
  for (const p of pieces) for (const s of p) { v.setInt16(o, Math.max(-1, Math.min(1, s)) * 32767, true); o += 2; }
  return new Blob([v], { type: "audio/wav" });
}
