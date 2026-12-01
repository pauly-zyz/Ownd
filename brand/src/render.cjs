// Renders brand/ownd-logo.{png,gif} (500x500) and brand/ownd-banner.{png,gif} (1500x500).
//   node brand/src/render.cjs
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..");
const TMP = path.join(require("os").tmpdir(), "ownd-brand-frames");
const FRAMES = 36, FPS = 18;

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 });
  await p.goto("file://" + path.join(__dirname, "assets.html"));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  for (const [id, name] of [["logo", "ownd-logo"], ["banner", "ownd-banner"]]) {
    const el = p.locator("#" + id);
    // Static PNG (frame 0). Banner PNG at 2x for crispness, then scaled to exactly 3000x1000? Keep spec sizes.
    await p.evaluate(() => window.renderFrame(0));
    await el.screenshot({ path: path.join(OUT, `${name}.png`) });
    for (let i = 0; i < FRAMES; i++) {
      await p.evaluate((t) => window.renderFrame(t), i / FRAMES);
      await el.screenshot({ path: path.join(TMP, `${name}-${String(i).padStart(3, "0")}.png`) });
    }
    const pal = path.join(TMP, `${name}-pal.png`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(TMP, `${name}-%03d.png`), "-vf", "palettegen=max_colors=256:stats_mode=full", pal]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(TMP, `${name}-%03d.png`), "-i", pal,
      "-lavfi", "paletteuse=dither=sierra2_4a", "-loop", "0", path.join(OUT, `${name}.gif`)]);
  }
  await b.close();
  for (const f of ["ownd-logo.png", "ownd-logo.gif", "ownd-banner.png", "ownd-banner.gif"]) {
    console.log(f, (fs.statSync(path.join(OUT, f)).size / 1024 / 1024).toFixed(2) + " MB");
  }
})();
