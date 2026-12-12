// 拆分后全路由巡检：每个页面渲染 + 无控制台错误
import puppeteer from 'puppeteer-core'
import { API, BASE, CHROME } from './lib/env.mjs'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const j = async (m, p, o = {}) => {
  const h = {}; if (o.token) h.Authorization = 'Bearer ' + o.token
  let b; if (o.body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(o.body) }
  const r = await fetch(API + p, { method: m, headers: h, body: b })
  return { status: r.status, json: await r.json().catch(() => null) }
}
const PW = 'Sweep' + Math.random().toString(36).slice(2, 6)
let tk = ''
for (const c of ['krabs', 'sandy', 'plankton', 'squidward', 'patrick']) {
  const r = await j('POST', '/auth/register', { body: { name: '巡检' + Math.random().toString(36).slice(2, 4), phone: '133' + String(Date.now()).slice(-8), password: PW, charId: c } })
  if (r.status === 201) { tk = r.json.data.token; break }
  if (!/占用|已注册|角色/.test(r.json?.error || '')) { console.log('注册失败', r.json); break }
}
console.log('token?', !!tk)

const routes = [
  '/', '/map', '/community', '/sale', '/sale-orders', '/auction', '/auction/A1001',
  '/house/H1001', '/house/H2001', '/publish', '/mine', '/fav', '/compare', '/bill',
  '/lease', '/booking', '/decorate', '/message', '/neighbor', '/profile', '/settings', '/help'
]
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'], defaultViewport: { width: 1440, height: 1000 } })
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)) })

// 登录态：设置 token 后整页加载
await page.goto(BASE + '/login?skipintro=1', { waitUntil: 'domcontentloaded' })
await page.evaluate((t) => { localStorage.setItem('xw-token', t); localStorage.removeItem('xiaowo-state-v2') }, tk)
await page.goto('about:blank')
await page.goto(BASE + '/?skipintro=1', { waitUntil: 'domcontentloaded' })
await sleep(1500)

const results = []
for (const r of routes) {
  const before = errs.length
  await page.goto(BASE + r + (r.includes('?') ? '&' : '?') + 'skipintro=1', { waitUntil: 'domcontentloaded' })
  await sleep(700)
  const info = await page.evaluate(() => ({
    h1: (document.querySelector('h1, .page-head h1, .detail__title')?.textContent || '').trim().slice(0, 30),
    len: document.body.innerText.trim().length
  }))
  const newErrs = errs.length - before
  results.push({ r, h1: info.h1, len: info.len, errs: newErrs })
}

let bad = 0
for (const x of results) {
  const okPage = x.len > 40 && x.errs === 0
  if (!okPage) bad++
  console.log(`${okPage ? 'OK  ' : 'BAD '} ${x.r.padEnd(16)} 文本${String(x.len).padStart(5)} 字符  错误${x.errs}  ${x.h1}`)
}
console.log(`\n${results.length} 个路由，异常 ${bad} 个`)
if (errs.length) { console.log('--- 错误明细 ---'); [...new Set(errs)].slice(0, 8).forEach((e) => console.log('  ' + e)) }
await browser.close()
process.exit(bad ? 1 : 0)
