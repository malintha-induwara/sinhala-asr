// Adapted from the TinyASR web demo (Apache-2.0), https://github.com/dkaraush/tinyasr
// Resamples here because a 16 kHz AudioContext gives silence on some devices.
registerProcessor("mic", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.t = 0; this.prevRaw = 0; this.prev = 0; this.out = [];
  }
  process([input]) {
    const c = input[0];
    if (!c) return true;
    const r = this.ratio, n = c.length, x = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = j ? c[j - 1] : this.prevRaw, b = c[j], d = j + 1 < n ? c[j + 1] : b;
      x[j] = r >= 2 ? (a + b + d) / 3 : b;
    }
    let t = this.t;
    while (t < n - 1) {
      const k = Math.floor(t), a = k < 0 ? this.prev : x[k];
      this.out.push(a + (x[k + 1] - a) * (t - k));
      t += r;
    }
    this.t = t - n; this.prevRaw = c[n - 1]; this.prev = x[n - 1];
    if (this.out.length >= 640) {
      const o = Float32Array.from(this.out);
      this.out = [];
      this.port.postMessage(o, [o.buffer]);
    }
    return true;
  }
});
