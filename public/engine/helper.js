// Adapted from the TinyASR web demo (Apache-2.0), https://github.com/dkaraush/tinyasr
onmessage = ev => {
  const w = ev.data, ctl = w.ctl;
  const env = {
    memory: w.memory,
    now: () => performance.now() / 1000,
    parallel_for: () => { throw new Error("nested parallel step"); },
  };
  const ex = new WebAssembly.Instance(w.module, { env }).exports;
  ex.__stack_pointer.value = w.stackTop;
  ex.__wasm_init_tls(w.tls);
  postMessage("up");
  let seen = 0;
  for (;;) {
    for (let k = 0; Atomics.load(ctl, 0) === seen; k++) if (k > w.spin) Atomics.wait(ctl, 0, seen);
    seen = Atomics.load(ctl, 0);
    const n = ctl[1], task = ctl[4], ctx = ctl[5];
    for (;;) {
      const i = Atomics.add(ctl, 2, 1);
      if (i >= n) break;
      ex.tinyasr_web_task(task, ctx, i);
    }
    Atomics.add(ctl, 3, 1);
    Atomics.notify(ctl, 3);
  }
};
