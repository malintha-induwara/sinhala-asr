import { STRINGS } from "./strings.js";
import { decode, isDownloaded, load, openMic, wav } from "./engine.js";
import { createWave } from "./wave.js";

const $ = id => document.getElementById(id);
const text = $("text"), player = $("player"), wave = createWave($("wave"));
const memory = (area, key, value) => {
  try { return value === undefined ? area.getItem(key) : area.setItem(key, value); } catch { return null; }
};

let ui = memory(localStorage, "ui") || (navigator.languages?.some(l => /^si\b/i.test(l)) ? "si" : "en");
let message = [null];
const t = (key, values = {}) => STRINGS[ui][key].replace(/\{(\w+)\}/g, (_, k) => values[k]);
function say(key, values, bad = false) {
  message = [key, values, bad];
  $("status").textContent = key ? t(key, values) : "";
  $("status").classList.toggle("bad", bad);
}
function translate() {
  document.documentElement.lang = ui;
  document.title = t("name");
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll("[data-label]")) el.ariaLabel = t(el.dataset.label);
  $("language").textContent = ui === "en" ? "සිංහල" : "English";
  $("language").lang = ui === "en" ? "si" : "en";
  say(...message);
}
const label = (el, key) => { el.dataset.t = key; el.textContent = t(key); };
$("language").onclick = () => { ui = ui === "en" ? "si" : "en"; memory(localStorage, "ui", ui); translate(); };

const tabs = [$("tab-speak"), $("tab-upload")];
function openTab(tab, focus) {
  document.body.dataset.tab = tab.dataset.tab;
  for (const b of tabs) { b.ariaSelected = b === tab; b.tabIndex = b === tab ? 0 : -1; }
  if (focus) tab.focus();
}
for (const b of tabs) {
  b.onclick = () => openTab(b);
  b.onkeydown = e => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") openTab(tabs[1 - tabs.indexOf(b)], true); };
}

let state = "idle";
function enter(next) {
  state = document.body.dataset.state = next;
  const idle = next === "idle", working = part !== null || hasText();
  document.body.dataset.view = working ? "work" : "start";
  $("mic").disabled = $("choose").disabled = !idle;
  $("cancel").disabled = false;
  $("progress").hidden = next !== "loading" && next !== "file";
  text.contentEditable = idle ? "true" : "false";
  $("undo").hidden = !idle || working || !removed;
  refresh();
  if (document.activeElement === document.body || !document.activeElement.checkVisibility()) {
    const to = { listening: "stop", file: "cancel", idle: working ? "copy" : document.body.dataset.tab === "speak" ? "mic" : "choose" }[next];
    if (to && touched) $(to).focus({ preventScroll: true });
  }
}
let touched = false;
addEventListener("click", () => { touched = true; }, true);
function fail(err) {
  console.error(err, err?.cause ?? "");
  recording?.mic?.close();
  recording = null;
  say(STRINGS.en[err?.code] ? err.code : "eEngine", {}, true);
  enter("idle");
}

let part = null;
const hasText = () => text.textContent.trim() !== "";
function refresh() {
  $("copy").disabled = $("save").disabled = !hasText();
  if (state === "idle") memory(sessionStorage, "text", text.innerText);
}
function append(parent, words, afterText) {
  words.forEach((w, i) => {
    if (/^\n+$/.test(w.text)) { parent.append(w.text); return; }
    if ((i || afterText) && !w.join && !parent.textContent.endsWith("\n")) parent.append(" ");
    const s = document.createElement("span");
    s.className = "w"; s.dataset.at = w.start; s.textContent = w.text;
    parent.append(s);
  });
}
function begin() {
  removed = null;
  text.querySelectorAll(".w").forEach(w => w.replaceWith(w.textContent));
  text.normalize();
  const p = document.createElement("p"), final = document.createElement("span"), open = document.createElement("span");
  open.className = "open";
  p.append(final, open);
  text.append(p);
  part = { p, final, open };
  player.hidden = true;
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute("src");
}
function show(events) {
  const follow = text.scrollHeight - text.scrollTop - text.clientHeight < 60;
  for (const e of events) {
    if (e.type === "commit") { append(part.final, e.words, part.final.hasChildNodes()); part.open.replaceChildren(); }
    else if (e.type === "replace") { part.final.replaceChildren(); append(part.final, e.words, false); part.open.replaceChildren(); }
    else if (e.type === "partial") { part.open.replaceChildren(); append(part.open, [...e.open, ...e.tail], part.final.hasChildNodes()); }
  }
  if (follow) text.scrollTop = text.scrollHeight;
}
function finish(source, key) {
  const any = part.p.textContent.trim() !== "";
  if (any) { player.src = URL.createObjectURL(source); player.hidden = false; }
  else part.p.remove();
  part = null;
  if (any || key === "cancelled") say(key); else say("nothing", {}, true);
  enter("idle");
}

let worker = null, loading = null;
function engine() {
  return loading ??= load({
    onProgress(a, b) { $("progress").value = a / b; if (state === "loading") say("downloading", { a: (a / 1e6).toFixed(0), b: (b / 1e6).toFixed(0) }); },
    onLoaded() { $("progress").removeAttribute("value"); if (state === "loading") say("starting"); },
  }).then(w => {
    worker = w;
    w.onmessage = ({ data }) => receive(data);
    w.onerror = e => broken(e.message);
  }, err => { loading = null; throw err; });
}
function broken(cause) {
  worker?.terminate();
  worker = loading = null;
  if (part && !part.p.textContent.trim()) part.p.remove();
  part = null;
  fail(Object.assign(new Error("engine", { cause }), { code: "eEngine" }));
}
function receive(m) {
  if (m.type === "events") { if (part) show(m.ev); }
  else if (m.type === "progress") {
    $("progress").value = m.done; wave.progress(m.done);
    if (state === "file") say("working", { name: source.name, p: Math.round(100 * m.done) });
  }
  else if (m.type === "stopped") finish(source, "yourText");
  else if (m.type === "filedone") { wave.progress(1); finish(source, "yourText"); text.scrollTop = 0; }
  else if (m.type === "cancelled") finish(source, "cancelled");
  else if (m.type === "error") broken(m.text);
}
async function prepare() {
  if (worker) return;
  enter("loading");
  say("starting");
  await engine();
}

let recording = null, source = null;
const clock = n => { const s = Math.floor(n / 16000); $("timer").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
async function startMic() {
  try {
    if (!worker) { await prepare(); say("ready"); enter("idle"); return; }  // the microphone needs a fresh click
    enter("opening");
    const rec = recording = { pieces: [], total: 0, heard: 0, peak: 0, raw: true, mic: null };
    const onAudio = x => {
      if (recording !== rec || state !== "listening") return;
      for (const v of x) rec.peak = Math.max(rec.peak, Math.abs(v));
      rec.heard += x.length;
      clock(rec.total += x.length);
      wave.push(x);
      rec.pieces.push(x);
      worker.postMessage({ type: "audio", x });
      // Some devices only send silence until the browser's own processing is on.
      if (rec.peak < .001 && rec.heard > 32000) {
        rec.heard = 0;
        if (rec.raw) {
          rec.raw = false;
          rec.mic.close();
          openMic(false, onAudio).then(m => { if (recording === rec) rec.mic = m; else m.close(); }, err => { if (recording === rec) { stopMic(); say(err.code, {}, true); } });
        } else say("eSilent", {}, true);
      } else if (rec.peak >= .001 && message[0] === "eSilent") say("listening");
    };
    rec.mic = await openMic(true, onAudio);
    worker.postMessage({ type: "start" });
    begin();
    clock(0);
    wave.listen();
    say("listening");
    enter("listening");
    navigator.wakeLock?.request("screen").then(l => { if (recording === rec) rec.lock = l; else l.release(); }, () => {});
  } catch (err) { fail(err); }
}
function stopMic() {
  const rec = recording;
  recording = null;
  rec.mic.close();
  rec.lock?.release();
  source = wav(rec.pieces);
  say("finishing");
  enter("finishing");
  worker.postMessage({ type: "stop" });
}
$("mic").onclick = $("more").onclick = startMic;
$("stop").onclick = stopMic;

async function transcribe(file) {
  if (!file || state !== "idle") return;
  try {
    await prepare();
    enter("reading");
    say("reading", { name: file.name });
    const x = await decode(file);
    source = file;
    begin();
    wave.show(x);
    $("progress").value = 0;
    say("working", { name: file.name, p: 0 });
    enter("file");
    worker.postMessage({ type: "file", x }, [x.buffer]);
  } catch (err) { fail(err); }
}
$("choose").onclick = () => $("file").click();
$("cancel").onclick = () => { $("cancel").disabled = true; worker.postMessage({ type: "cancel" }); };
$("file").onchange = () => { transcribe($("file").files[0]); $("file").value = ""; };
let drags = 0;
const hasFile = e => e.dataTransfer?.types.includes("Files");
const mark = d => { drags = d; document.body.classList.toggle("dragging", drags > 0); };
addEventListener("dragenter", e => { if (hasFile(e)) mark(drags + 1); });
addEventListener("dragleave", e => { if (hasFile(e)) mark(Math.max(0, drags - 1)); });
addEventListener("dragover", e => { if (hasFile(e)) e.preventDefault(); });
addEventListener("drop", e => { if (hasFile(e)) { e.preventDefault(); mark(0); transcribe(e.dataTransfer.files[0]); } });

text.addEventListener("input", refresh);
text.addEventListener("paste", e => {
  e.preventDefault();
  document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
});
text.addEventListener("click", e => {
  const w = e.target.closest(".w");
  if (w && !player.hidden) player.currentTime = +w.dataset.at;
});
player.addEventListener("timeupdate", () => {
  let now = null;
  for (const w of text.querySelectorAll(".w")) { if (+w.dataset.at > player.currentTime) break; now = w; }
  text.querySelector(".now")?.classList.remove("now");
  if (!player.paused) now?.classList.add("now");
});
player.addEventListener("pause", () => text.querySelector(".now")?.classList.remove("now"));

$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(text.innerText.trim());
    label($("copy"), "copied");
    setTimeout(() => label($("copy"), "copy"), 1600);
  } catch { say("copyFailed", {}, true); }
};
$("save").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text.innerText.trim() + "\n"], { type: "text/plain;charset=utf-8" }));
  a.download = (source?.name?.replace(/\.[^.]+$/, "") || "sinhala-text") + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
let removed = null;
$("new").onclick = () => {
  if (hasText()) removed = [...text.childNodes];
  text.replaceChildren();
  player.pause();
  player.hidden = true;
  say(null);
  enter("idle");
};
$("undo").onclick = () => {
  text.replaceChildren(...removed);
  removed = null;
  player.hidden = !player.src;
  say("yourText");
  enter("idle");
};
addEventListener("beforeunload", e => { if (["listening", "finishing", "file"].includes(state)) e.preventDefault(); });

const kept = memory(sessionStorage, "text");
if (kept?.trim()) for (const line of kept.trim().split(/\n{2,}/)) { const p = document.createElement("p"); p.textContent = line; text.append(p); }
openTab(tabs[0]);
if (hasText()) say("yourText");
translate();
enter("idle");
isDownloaded().then(async yes => {
  if (state !== "idle" || !yes) return;
  await prepare();
  say(hasText() ? "yourText" : null);
  enter("idle");
}).catch(fail);
