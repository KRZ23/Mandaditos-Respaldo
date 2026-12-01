// Graba docs/splash/splash_mandaditos.html cuadro por cuadro con su reloj (window.__seek)
// y arma un MP4 H.264 para `mobile/assets/splash/splash.mp4`.
//
// Corre fuera del repo, en una carpeta con sus dos dependencias:
//   npm i playwright ffmpeg-static && npx playwright install chromium
//   node render-video.mjs <ruta>/docs/splash/splash_mandaditos.html <ruta>/mobile/assets/splash/splash.mp4 60
// Deja al lado `splash_final.png` (el último cuadro). Le cambia la letra de la frase a Nunito Sans, la de la app.
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const ffmpeg = require('ffmpeg-static')
const [, , html, out, fpsArg] = process.argv
const FPS = Number(fpsArg || 60)
const TOTAL = 4.3 + 0.9 // T + HOLD del HTML
// Los cuadros van a una carpeta temporal, nunca junto al video (que está en el repo).
const frames = path.join(os.tmpdir(), 'mandaditos-splash-frames')
rmSync(frames, { recursive: true, force: true })
mkdirSync(frames, { recursive: true })

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2 })
await page.goto('file://' + path.resolve(html), { waitUntil: 'networkidle' })
await page.addStyleTag({ url: 'https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@700;800&display=block' })
await page.addStyleTag({ content: `
  html,body{margin:0!important;padding:0!important;background:#fff!important;overflow:hidden!important}
  #stage{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:99999;background:#fff}
  .tag{font-family:"Nunito Sans",sans-serif!important}
`})
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(300)

const n = Math.round(TOTAL * FPS)
for (let i = 0; i <= n; i++) {
  await page.evaluate((t) => window.__seek(t), i / FPS)
  await page.screenshot({ path: path.join(frames, `f${String(i).padStart(4, '0')}.png`) })
}
await browser.close()

execFileSync(ffmpeg, [
  '-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(frames, 'f%04d.png'),
  '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'slow',
  '-movflags', '+faststart', '-an', out,
], { stdio: 'inherit' })
// El último cuadro, sin pérdida: la app lo pone debajo del video para el fundido.
copyFileSync(path.join(frames, `f${String(n).padStart(4, '0')}.png`), path.join(path.dirname(out), 'splash_final.png'))
console.log(`listo: ${n + 1} cuadros a ${FPS} fps -> ${out}`)
