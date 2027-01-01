export function createWave(canvas) {
  const g = canvas.getContext("2d");
  let levels = [], live = false, done = 0, queued = false;
  const count = () => Math.max(12, Math.floor(canvas.clientWidth / 8));

  function paint() {
    queued = false;
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1, n = count(), step = w / n;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const style = getComputedStyle(canvas), rest = style.color, active = style.accentColor;
    for (let i = 0; i < n; i++) {
      let v, on;
      if (live) { v = levels[levels.length - n + i] ?? 0; on = v > 0; }
      else { v = levels[Math.floor(i / n * levels.length)] ?? 0; on = i / n < done; }
      const bar = Math.max(4, v * h);
      g.fillStyle = on ? active : rest;
      g.beginPath(); g.roundRect(i * step + (step - 4) / 2, (h - bar) / 2, 4, bar, 2); g.fill();
    }
  }
  const draw = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  const level = (x, a = 0, b = x.length) => {
    let s = 0;
    for (let i = a; i < b; i++) s += x[i] * x[i];
    return Math.min(1, 1.7 * Math.sqrt(Math.sqrt(s / Math.max(1, b - a))));
  };
  new ResizeObserver(draw).observe(canvas);
  addEventListener("themechange", draw);

  return {
    listen() { live = true; levels = []; draw(); },
    push(x) { levels.push(level(x)); if (levels.length > 1000) levels.splice(0, 500); draw(); },
    show(x) {
      live = false; done = 0;
      const n = 240, size = x.length / n;
      levels = Array.from({ length: n }, (_, i) => level(x, Math.floor(i * size), Math.floor((i + 1) * size)));
      draw();
    },
    progress(p) { done = p; draw(); },
  };
}
