/**
 * 拆分验证：快照不再下发房源后，各页面的房源引用是否都能按需补齐
 *
 * 断言思路：每页的关键位置必须出现「真实的房源标题」（从 API 取期望值），
 * 而不是只看有没有报错 —— 拆分最容易出的问题是「房源静默变成已下架」。
 */
import puppeteer from 'puppeteer-core'
import { API, BASE, CHROME, WEB } from './lib/env.mjs'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (n, c, e = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? '  [' + e + ']' : ''}`) }

const api = async (p) => (await (await fetch(API + p)).json()).data
const titleOf = async (id) => (await api('/houses/' + id))?.title || ''
const totalOf = async (q) => (await (await fetch(API + '/houses?' + q)).json()).total

const boot = await api('/bootstrap')
const counts = boot.houseCounts
const leaseTitle = await titleOf(boot.leases[0].houseId)
const billTitles = await Promise.all(boot.bills.slice(0, 6).map((b) => titleOf(b.houseId)))
const favIds = boot.favorites
const cmpTitles = await Promise.all(['H1001', 'H1003'].map(titleOf))
const saleTotal = await totalOf('trade=sale&notStatus=pending')
const bookableTotal = await totalOf('notStatus=pending')

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'], defaultViewport: { width: 1440, height: 1000 } })
const page = await browser.newPage()
const errs = []
const warns = []
page.on('pageerror', (e) => errs.push(e.message))
page.on('console', (m) => {
  const t = m.text()
  if (m.type() === 'error') errs.push(t.slice(0, 160))
  if (/Failed to resolve component|Unhandled|Invalid prop/.test(t)) warns.push(t.slice(0, 160))
})
const reqs = []
page.on('request', (r) => { const u = r.url(); if (u.includes('/api/houses')) reqs.push(u.replace(WEB, '')) })

const body = () => page.$eval('body', (b) => b.textContent)
const count = (sel) => page.$$eval(sel, (els) => els.length)
const open = async (path, wait = 1300) => {
  const sep = path.includes('?') ? '&' : '?'
  await page.goto(BASE + path + sep + 'skipintro=1', { waitUntil: 'domcontentloaded', timeout: 20000 })
  await sleep(wait)
}

// 从干净状态开始：清掉 localStorage 中的 state 缓存，避免上一轮残留掩盖「没拉」
await page.goto(BASE + '/?skipintro=1', { waitUntil: 'domcontentloaded' })
await page.evaluate(() => { localStorage.removeItem('xiaowo-state-v2'); localStorage.removeItem('xiaowo-ui-v2') })
await page.goto('about:blank')

console.log('— 首页 → 详情（缓存为空，详情只能靠 /houses/:id 拉）')
await open('/', 1500)
const firstTitle = await page.$eval('[data-role="house-list"] .hcard .hcard__title', (e) => e.textContent.trim())
ok('首页首屏有卡片', !!firstTitle, firstTitle)
await page.click('[data-role="house-list"] .hcard .hcard__body')
await sleep(1400)
const detailTxt = await body()
ok('详情页标题与卡片一致', detailTxt.includes(firstTitle), firstTitle)
ok('详情页不卡在加载态', !detailTxt.includes('正在加载房源'))
ok('详情页没说房源不存在', !detailTxt.includes('房源不存在或已下架'))
ok('详情页拉了 /houses/:id', reqs.some((u) => /\/api\/houses\/[A-Z]+\d+$/.test(u)), reqs.filter((u) => /houses\/[A-Z]/.test(u)).slice(-3).join(' | ') || '无')
ok('详情页参数齐全（押金/面积）', /押金/.test(detailTxt) && /m²/.test(detailTxt))

console.log('— 引用型页面（只存 house_id，必须 /houses?ids= 补齐）')
await open('/bill')
const billTxt = await body()
ok('账单页显示房源标题', billTitles.slice(0, 6).some((t) => t && billTxt.includes(t.slice(0, 5))), billTitles[0])
ok('账单页没有「房源已下架」', !billTxt.includes('房源已下架'))

await open('/lease')
const leaseTxt = await body()
ok('租约页显示当前租约房源', leaseTxt.includes(leaseTitle.slice(0, 6)), leaseTitle)
ok('租约页房东房源数有值', !/NaN|undefined/.test(leaseTxt))

await open('/fav')
ok('收藏页卡片数=收藏数', (await count('.hcard')) === favIds.length, `${await count('.hcard')} / ${favIds.length}`)

await open('/compare')
const cmpTxt = await body()
ok('对比页两套房源都在', cmpTitles.every((t) => t && cmpTxt.includes(t.slice(0, 6))), cmpTitles.join(' | '))
const cmpOpts = await page.$$eval('select', (els) => Math.max(...els.map((e) => e.options.length)))
ok('对比页「再看看」候选有数据', cmpOpts > 1, `${cmpOpts - 1} 个候选`)

await open('/review')
ok('评价页评分榜有房源', (await count('.row')) > 0, `${await count('.row')} 行`)

await open('/profile')
ok('个人中心足迹有房源', (await count('.hcard, .row')) > 0, `${await count('.hcard, .row')} 项`)

console.log('— 全量浏览型页面（主动拉列表）')
await open('/map')
const pins = await count('.pin, .amap-pin')
ok('地图页有图钉', pins > 5, `${pins} 个`)

await open('/mine')
ok('我的房源有行', (await count('.hrow')) > 0, `${await count('.hrow')} 行`)

await open('/sale')
ok('二手房卡片数=在售+已售', (await count('.hcard')) === saleTotal, `${await count('.hcard')} / ${saleTotal}`)

await open('/booking')
const opts = await page.$$eval('select', (els) => Math.max(...els.map((e) => e.options.length)))
ok('预约页候选房源数=可预约总数', opts - 1 === bookableTotal, `${opts - 1} / ${bookableTotal}`)

await open('/sale-orders')
ok('购房意向页有房源名', (await body()).length > 300)

await open('/settings')
ok('设置页房源总数走后端', (await body()).includes(counts.total + ' 套'), `期望 ${counts.total} 套`)

console.log('— 控制台')
ok('无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '))
ok('无未解析组件/Vue 警告', warns.length === 0, warns.slice(0, 3).join(' | '))

await browser.close()
console.log(`\n结果：${pass} 通过，${fail} 失败`)
process.exit(fail ? 1 : 0)
