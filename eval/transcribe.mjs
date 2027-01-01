// node eval/transcribe.mjs [--model file.tzf] [--name tinyasr] [--beam 1]
import { fork } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const data = join(import.meta.dirname, "data");
const { values: o } = parseArgs({ options: {
  model: { type: "string", default: join(data, "gu-bn-pa-si-or-as.tzf") }, name: { type: "string", default: "tinyasr" }, beam: { type: "string", default: "1" },
} });

if (!process.send) {
  const n = Math.max(1, Math.min(8, availableParallelism() - 2)), all = [];
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
    const child = fork(import.meta.filename, process.argv.slice(2), { env: { ...process.env, PART: `${i}/${n}` } });
    child.on("message", r => all.push(r));
    child.on("exit", code => code ? reject(new Error(`worker ${i} failed`)) : resolve());
  })));
  writeFileSync(join(data, `out_${o.name}.jsonl`), all.map(r => JSON.stringify(r) + "\n").join(""));
  console.log(`${all.length} clips -> eval/data/out_${o.name}.jsonl`);
} else {
  const [part, parts] = process.env.PART.split("/").map(Number);
  const wasm = new WebAssembly.Module(readFileSync(join(import.meta.dirname, "../public/engine/tinyasr-relaxed.wasm")));
  const x = new WebAssembly.Instance(wasm, { env: { now: () => performance.now() / 1000 } }).exports;
  const bytes = () => new Uint8Array(x.memory.buffer);
  const put = b => { const p = x.tinyasr_alloc(b.length); bytes().set(b, p); return p; };
  const str = p => { const m = bytes(); return new TextDecoder().decode(m.subarray(p, m.indexOf(0, p))); };
  const err = put(new Uint8Array(512)), must = p => { if (!p) throw new Error(str(err)); return p; };
  const speech = readFileSync(o.model), vad = readFileSync(join(data, "silero_vad.onnx"));
  const models = must(x.tinyasr_load(put(speech), speech.length, put(vad), vad.length, err, 512));
  const lang = put(new TextEncoder().encode("si\0"));
  for (const r of JSON.parse(readFileSync(join(data, "manifest.json"))).filter((_, i) => i % parts === part)) {
    const pcm = readFileSync(join(data, "pcm", r.id + ".f32")), p = put(pcm);
    const f = must(x.tinyasr_file_new(models, lang, +o.beam, err, 512));
    x.tinyasr_file_push(f, p, pcm.length / 4);
    x.tinyasr_file_finish(f);
    let hyp = "";
    for (let w; (w = x.tinyasr_file_next(f));) for (const q of JSON.parse(str(w))) hyp += (q.join ? "" : " ") + q.text;
    x.tinyasr_file_free(f);
    x.tinyasr_dealloc(p, pcm.length);
    process.send({ id: r.id, hyp: hyp.trim() });
  }
  process.disconnect();
}
