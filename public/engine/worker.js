// Adapted from the TinyASR web demo (Apache-2.0), https://github.com/dkaraush/tinyasr

// Wider beams drop more unclear speech, see eval/README.md
const BEAM = 1;
const SPIN = 2000;

let x, memory, helpers = 0, ctl;
let models = 0, session = 0, lang = "", cancelled = false;

const bytes = () => new Uint8Array(memory.buffer);
function str(p) {
  if (!p) return null;
  const m = bytes();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}
function withBytes(b, f) {
  const p = x.tinyasr_alloc(b.length);
  bytes().set(b, p);
  try { return f(p, b.length); } finally { x.tinyasr_dealloc(p, b.length); }
}
const withAudio = (a, f) => withBytes(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), p => f(p, a.length));
function checked(what, f) {
  return withBytes(new Uint8Array(512), (err, n) => {
    const r = f(err, n);
    if (!r) throw new Error(str(err) || what);
    return r;
  });
}

function parallelFor(n, task, ctx) {
  ctl[1] = n; ctl[4] = task; ctl[5] = ctx;
  Atomics.store(ctl, 2, 0); Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1); Atomics.notify(ctl, 0);
  for (;;) {
    const i = Atomics.add(ctl, 2, 1);
    if (i >= n) break;
    x.tinyasr_web_task(task, ctx, i);
  }
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < helpers; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
}

const now = () => performance.now() / 1000;

async function compile(name) {
  for (const suffix of ["-relaxed", ""]) {
    const r = await fetch(name + suffix + ".wasm");
    if (!r.ok) continue;
    const b = await r.arrayBuffer();
    if (WebAssembly.validate(b)) return WebAssembly.compile(b);
  }
  throw new Error("unsupported-browser");
}

async function startThreaded(threads) {
  const module = await compile("tinyasr-mt"), pool = [];
  let timer;
  try {
    memory = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
    ctl = new Int32Array(new SharedArrayBuffer(64));  // step, n, next, done, task, ctx
    x = new WebAssembly.Instance(module, { env: { memory, now, parallel_for: parallelFor } }).exports;
    const STACK = 1 << 20;
    await new Promise((resolve, reject) => {
      let up = 0;
      timer = setTimeout(() => reject(new Error("helper threads did not start")), 10000);
      for (let k = 1; k < threads; k++) {
        const w = new Worker("helper.js");
        pool.push(w);
        w.onerror = w.onmessageerror = e => { e.preventDefault(); reject(new Error("helper thread failed")); };
        w.onmessage = () => { if (++up === threads - 1) resolve(); };
        w.postMessage({ module, memory, ctl, spin: SPIN, stackTop: x.tinyasr_alloc(STACK) + STACK, tls: x.tinyasr_alloc(x.__tls_size.value) });
      }
    });
    helpers = pool.length;
  } catch (err) {
    pool.forEach(w => w.terminate());
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
async function startSingle() {
  x = new WebAssembly.Instance(await compile("tinyasr"), { env: { now } }).exports;
  memory = x.memory;
  helpers = 0;
}

async function init(m) {
  if (m.threads > 1) {
    try { await startThreaded(m.threads); } catch (err) { console.warn("Using one thread:", err); await startSingle(); }
  } else await startSingle();
  lang = m.lang;
  models = checked("could not load the model", (err, n) =>
    withBytes(m.speech, (a, an) => withBytes(m.vad, (v, vn) => x.tinyasr_load(a, an, v, vn, err, n))));
  checked("could not load the paragraph model", (err, n) =>
    withBytes(m.paragraphs, (p, pn) => x.tinyasr_set_para(models, p, pn, err, n)));
  if (helpers) x.tinyasr_set_parallel_for(models, x.tinyasr_web_parallel_for(), 0, helpers + 1);
  postMessage({ type: "ready", threads: helpers + 1 });
}

const open = make => checked("could not start", (err, n) => withBytes(new TextEncoder().encode(lang + "\0"), l => make(l, err, n)));
const events = json => postMessage({ type: "events", ev: JSON.parse(json) });

function endSession() {
  if (!session) return;
  events(str(x.tinyasr_session_finish(session)));
  x.tinyasr_session_free(session);
  session = 0;
}

async function transcribe(audio) {
  const t = performance.now(), seconds = audio.length / 16000;
  cancelled = false;
  const f = open((l, err, n) => x.tinyasr_file_new(models, l, BEAM, err, n));
  try {
    const drain = () => {
      for (let r; (r = x.tinyasr_file_next(f));) postMessage({ type: "events", ev: [{ type: "commit", words: JSON.parse(str(r)) }] });
      postMessage({ type: "progress", done: Math.min(1, Math.max(0, x.tinyasr_file_position(f)) / seconds) });
    };
    const STEP = 16000 * 5;
    for (let o = 0; o < audio.length; o += STEP) {
      withAudio(audio.subarray(o, o + STEP), (p, n) => x.tinyasr_file_push(f, p, n));
      drain();
      await new Promise(r => setTimeout(r));  // let a cancel message in
      if (cancelled) { postMessage({ type: "cancelled" }); return; }
    }
    x.tinyasr_file_finish(f);
    drain();
    postMessage({ type: "filedone", speed: seconds / ((performance.now() - t) / 1000) });
  } finally {
    x.tinyasr_file_free(f);
  }
}

onmessage = async ({ data: m }) => {
  try {
    if (m.type === "init") await init(m);
    else if (m.type === "start") { endSession(); session = open((l, err, n) => x.tinyasr_session_new(models, l, x.tinyasr_clock(), BEAM, 0, err, n)); }
    else if (m.type === "audio") { if (session) events(withAudio(m.x, (p, n) => str(x.tinyasr_session_push(session, p, n)))); }
    else if (m.type === "stop") { endSession(); postMessage({ type: "stopped" }); }
    else if (m.type === "file") await transcribe(m.x);
    else if (m.type === "cancel") cancelled = true;
  } catch (err) {
    postMessage({ type: "error", during: m.type, text: String(err?.message || err) });
  }
};
