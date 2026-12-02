const { chromium } = require("playwright"); const path = require("path"); const fs = require("fs"); const { execFileSync } = require("child_process");
(async () => { const D = path.join(__dirname, ".."); const T = path.join(require("os").tmpdir(), "ownd-brand-frames"); fs.rmSync(T, { recursive: true, force: true }); fs.mkdirSync(T);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1600, height: 1300 }, deviceScaleFactor: 1 });
  await p.goto("file://" + path.join(__dirname, "assets.html")); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  const N = 48, FPS = 20;
  for (const [id, name] of [["logo", "ownd-logo"], ["banner", "ownd-banner"]]) {
    await p.evaluate(() => window.renderFrame(0));
    await p.locator("#" + id).screenshot({ path: path.join(D, `${name}.png`) });
    for (let i = 0; i < N; i++) { await p.evaluate((t) => window.renderFrame(t), i / N); await p.locator("#" + id).screenshot({ path: path.join(T, `${name}-${String(i).padStart(3, "0")}.png`) }); }
    const pal = path.join(T, `${name}-pal.png`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(T, `${name}-%03d.png`), "-vf", "palettegen=max_colors=256:stats_mode=full", pal]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(T, `${name}-%03d.png`), "-i", pal, "-lavfi", "paletteuse=dither=sierra2_4a", "-loop", "0", path.join(D, `${name}.gif`)]);
  }
  await b.close();
  for (const f of ["ownd-logo.png", "ownd-logo.gif", "ownd-banner.png", "ownd-banner.gif"]) console.log(f, (fs.statSync(path.join(D, f)).size / 1048576).toFixed(2) + " MB");
})();
