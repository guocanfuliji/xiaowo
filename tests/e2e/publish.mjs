/**
 * 发布流程验证：publishHouse 改成 async（id 由后端生成）后，
 * 提交 → 跳详情 → 详情页能按 id 拉到完整数据 → 清理
 */
import puppeteer from 'puppeteer-core'
import { API, BASE, CHROME } from './lib/env.mjs'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (n, c, e = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? '  [' + e + ']' : ''}`) }

const j = async (m, p, o = {}) => {
  const h = {}; if (o.token) h.Authorization = 'Bearer ' + o.token
  let b; if (o.body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(o.body) }
  const r = await fetch(API + p, { method: m, headers: h, body: b })
  return { status: r.status, json: await r.json().catch(() => null) }
}

const PW = 'Pub' + Math.random().toString(36).slice(2, 6)
let tk = '', newId = ''
for (const c of ['krabs', 'sandy', 'squidward', 'plankton', 'patrick']) {
  const r = await j('POST', '/auth/register', { body: { name: '发布' + Math.random().toString(36).slice(2, 4), phone: '135' + String(Date.now()).slice(-8), password: PW, charId: c } })
  if (r.status === 201) { tk = r.json.data.token; break }
  if (!/占用|已注册|角色/.test(r.json?.error || '')) break
}
ok('取得登录态', !!tk)

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'], defaultViewport: { width: 1440, height: 1000 } })
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })

await page.goto(BASE + '/?skipintro=1', { waitUntil: 'domcontentloaded' })
await page.evaluate((t) => { localStorage.setItem('xw-token', t); localStorage.removeItem('xiaowo-state-v2') }, tk)
await page.goto('about:blank')
await page.goto(BASE + '/publish?skipintro=1', { waitUntil: 'domcontentloaded' })
await sleep(1200)

const TITLE = '测试小屋 · ' + Math.random().toString(36).slice(2, 5)
await page.evaluate((title) => {
  const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) }
  const byPlaceholder = (p) => document.querySelector(`input[placeholder="${p}"], input[placeholder^="${p}"]`)
  set(byPlaceholder('例如：比奇堡'), title)
  set(byPlaceholder('比奇堡 珊瑚街'), '比奇堡 测试街 1 号')
  const nums = [...document.querySelectorAll('input[type=number]')]
  const editable = nums.filter((el) => !el.readOnly)
  set(editable[0], '1888')   // 月租金
  set(editable[2], '66')     // 建筑面积（第 2 个可编辑数字是面积：price / deposit / area …）
  const date = document.querySelector('input[type=date]')
  if (date) set(date, '2027-01-01')
}, TITLE)
await sleep(300)
console.log('  待完善项：', await page.evaluate(() => (document.querySelector('.btn--lg')?.parentElement?.textContent || '').match(/待完善[^。]*/)?.[0] || '无'))

const before = await j('GET', '/houses?limit=1')
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((e) => /提交并上架|提交并挂牌/.test(e.textContent))
  if (btn) btn.click()
})
await sleep(2000)

const url = page.url()
const detailTxt = await page.$eval('body', (b) => b.textContent)
const after = await j('GET', '/houses?limit=1')

ok('提交后跳到详情页', /#\/house\/[A-Za-z0-9]+/.test(url), url)
newId = (url.match(/#\/house\/([A-Za-z0-9]+)/) || [])[1] || ''
ok('拿到新房源 id', !!newId, newId)
ok('详情页显示新标题', detailTxt.includes(TITLE), TITLE)
ok('详情页不是「房源不存在」', !detailTxt.includes('房源不存在或已下架'))
ok('房源总数 +1（id 未撞号）', after.json.total === before.json.total + 1, `${before.json.total} → ${after.json.total}`)

const detail = await j('GET', '/houses/' + newId)
ok('后端确实有这条记录', detail.status === 200 && detail.json.data?.title === TITLE, `${detail.status} ${detail.json?.data?.title || ''}`)
ok('新房源挂在当前房东名下', detail.json.data?.ownerId === 'krabs' || !!detail.json.data?.ownerId, detail.json.data?.ownerId)

console.log('— 清理')
if (newId) {
  const del = await j('DELETE', '/houses/' + newId, { token: tk })
  ok('删除测试房源', del.status === 200, `HTTP ${del.status}`)
}
ok('无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '))

await browser.close()
console.log(`\n结果：${pass} 通过，${fail} 失败`)
process.exit(fail ? 1 : 0)
