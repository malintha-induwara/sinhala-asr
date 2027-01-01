// Not a module: it has to run before the first paint.
{
  const root = document.documentElement, device = matchMedia("(prefers-color-scheme: dark)");
  const system = () => device.matches ? "dark" : "light";
  let chosen = null;
  try { chosen = localStorage.getItem("theme"); } catch {}
  const apply = () => {
    const theme = root.dataset.theme = chosen || system();
    document.querySelector("meta[name=theme-color]").content = theme === "dark" ? "#111317" : "#ffffff";
    document.getElementById("theme")?.setAttribute("aria-checked", theme === "dark");
    dispatchEvent(new Event("themechange"));
  };
  apply();
  device.addEventListener("change", apply);
  addEventListener("DOMContentLoaded", () => {
    apply();
    document.getElementById("theme").onclick = () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      chosen = next === system() ? null : next;
      try { chosen ? localStorage.setItem("theme", chosen) : localStorage.removeItem("theme"); } catch {}
      apply();
    };
  });
}
