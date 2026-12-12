/**
 * UI 验证：首页房源列表走服务端分页
 * 1) 首屏只渲染 8 张卡，请求带 limit=8&offset=0，且不再拉全量
 * 2) 「加载更多」按页追加，不重复、不遗漏，到末页按钮消失
 * 3) 街区筛选 / 关键词搜索 / 排序都改参数重新请求（不再本地过滤）
 */
import puppeteer from 'puppeteer-core'
import { API, WEB, ROOT as HOME, CHROME } from './lib/env.mjs'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (n, c, e = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? '  [' + e + ']' : ''}`) }

const api = async (p) => (await (await fetch(API + p)).json())
const RENT = 'trade=rent&notStatus=pending'

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'], defaultViewport: { width: 1440, height: 1000 } })
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })

const reqs = []
page.on('request', (r) => {
  const u = r.url()
  if (u.includes('/api/houses?')) reqs.push(decodeURIComponent(u.replace(WEB, '')))
})

const cards = () => page.$$eval('[data-role="house-list"] .hcard .hcard__title', (els) => els.map((e) => e.textContent.trim()))
const prices = () => page.$$eval('[data-role="house-list"] .hcard .price', (els) => els.map((e) => Number(String(e.textContent).replace(/[^\d]/g, ''))))
const totalText = () => page.$eval('.result-bar em', (e) => e.textContent.trim())

/** 按文字点按钮：避免 .btn--ghost 这类多命中选择器误点 */
const clickText = (sel, text) => page.$$eval(sel, (els, t) => {
  const el = els.find((e) => e.textContent.replace(/\s/g, '').includes(t))
  if (el) { el.click(); return true }
  return false
}, text.replace(/\s/g, ''))

const selectDistrict = (value) => page.$$eval('.filters select', (els, v) => {
  els[0].value = v
  els[0].dispatchEvent(new Event('change', { bubbles: true }))
}, value)

const clearQuery = () => page.$eval('.searchbar__field input', (el) => {
  el.value = ''
  el.dispatchEvent(new Event('input', { bubbles: true }))
})

await page.goto(HOME, { waitUntil: 'networkidle2' })
await sleep(600)
const total = (await api(`/houses?${RENT}`)).total

console.log('— 首屏')
ok('首屏 8 张卡', (await cards()).length === 8, `实际 ${(await cards()).length}`)
ok('总数来自后端', Number(await totalText()) === total, `页面 ${await totalText()} / 接口 ${total}`)
ok('首屏请求带 limit=8&offset=0', reqs.some((u) => u.includes('limit=8') && u.includes('offset=0')), reqs[0] || '无请求')
ok('首页不再拉全量房源', reqs.length > 0 && reqs.every((u) => u.includes('limit=')), reqs.join(' | '))
ok('「大家都在看」4 张', (await page.$$eval('[data-role="featured"] .hcard', (e) => e.length)) === 4)

console.log('— 加载更多')
const before = reqs.length
ok('点到「加载更多」', await clickText('button', '加载更多'))
await sleep(700)
const after = await cards()
ok('第二页追加到末页', after.length === total, `实际 ${after.length} / ${total}`)
ok('追加无重复', new Set(after).size === after.length, `唯一 ${new Set(after).size}`)
ok('翻页请求 offset=8', reqs.slice(before).some((u) => u.includes('offset=8')), reqs.slice(before).join(' | ') || '无新请求')
ok('到末页后按钮消失', !(await page.$eval('body', (b) => b.textContent.includes('加载更多房源'))))

console.log('— 筛选')
await selectDistrict('jelly')
await sleep(650)
const jelly = (await api(`/houses?${RENT}&district=jelly`)).total
ok('街区筛选后总数同步', Number(await totalText()) === jelly, `页面 ${await totalText()} / 接口 ${jelly}`)
ok('请求带 district=jelly', reqs.some((u) => u.includes('district=jelly')))
ok('筛选后卡片数=总数', (await cards()).length === jelly, `实际 ${(await cards()).length}`)

ok('点到「重置筛选」', await clickText('button', '重置筛选'))
await sleep(650)
ok('重置后回到全量总数', Number(await totalText()) === total, `页面 ${await totalText()} / 接口 ${total}`)

console.log('— 搜索')
await page.type('.searchbar__field input', '珊迪')
await sleep(650)
const kw = (await api(`/houses?${RENT}&q=${encodeURIComponent('珊迪')}`)).total
ok('搜索走服务端', Number(await totalText()) === kw, `页面 ${await totalText()} / 接口 ${kw}`)
ok('请求带 q=珊迪', reqs.some((u) => u.includes('q=珊迪')))

await clearQuery()
await sleep(650)
ok('清空关键词后恢复', Number(await totalText()) === total, `页面 ${await totalText()}`)

console.log('— 排序')
const b2 = reqs.length
ok('点到「价格从低到高」', await clickText('.sortbar .chip', '价格从低到高'))
await sleep(650)
ok('请求带 sort=priceAsc', reqs.slice(b2).some((u) => u.includes('sort=priceAsc')), reqs.slice(b2).join(' | ') || '无新请求')
const shown = await prices()
ok('首屏价格升序', shown.length > 0 && shown.join() === shown.slice().sort((a, b) => a - b).join(), `页面 ${shown.join(',')}`)

console.log('— 控制台')
ok('无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '))

// 失败排查用：截图落在 tests/e2e/.artifacts（已在 .gitignore）
await page.screenshot({ path: 'tests/e2e/.artifacts/home-pagination.png' })
await browser.close()
console.log(`\n结果：${pass} 通过，${fail} 失败`)
process.exit(fail ? 1 : 0)
