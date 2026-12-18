// Renders public/icon.svg to the PNG sizes iOS and Android need.
// Usage: node scripts/gen-icons.cjs   (needs Playwright + Chromium installed)
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

;(async () => {
  const pub = path.join(__dirname, '..', 'public')
  const svg = readFileSync(path.join(pub, 'icon.svg'), 'utf8')
  const browser = await chromium.launch()
  const page = await browser.newPage()
  for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>html,body{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`)
    await page.screenshot({ path: path.join(pub, name) })
  }
  await browser.close()
})()
