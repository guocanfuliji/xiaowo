/**
 * E2E 一键跑：先探活，再按顺序执行各套脚本，最后汇总。
 *
 * 用法：npm run test:e2e
 * 前置：npm run server（或 dev:all）与 npm run dev 都要在跑。
 */
import { spawn } from 'node:child_process'
import { API, WEB } from './lib/env.mjs'

const SUITES = [
  { file: 'routes.mjs', name: '22 条路由巡检' },
  { file: 'houses-pagination.mjs', name: '分页接口自检' },
  { file: 'catalog-split.mjs', name: '按需加载逐页断言' },
  { file: 'home-page.mjs', name: '首页分页 UI' },
  { file: 'publish.mjs', name: '发布流程' }
]

const probe = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) })
    return r.ok
  } catch (e) { return false }
}

console.log('— 探活')
const [apiOk, webOk] = await Promise.all([probe(API + '/health'), probe(WEB + '/')])
console.log(`  后端 ${API} ${apiOk ? '✅' : '❌'}`)
console.log(`  前端 ${WEB} ${webOk ? '✅' : '❌'}`)
if (!apiOk || !webOk) {
  console.error('\n服务没起来，先跑：npm run server  与  npm run dev（或 npm run dev:all）')
  process.exit(1)
}

const run = (file) => new Promise((resolve) => {
  const t0 = Date.now()
  const child = spawn(process.execPath, [new URL(file, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], {
    stdio: 'inherit'
  })
  child.on('close', (code) => resolve({ code: code ?? 1, ms: Date.now() - t0 }))
})

console.log('\n— 执行')
const results = []
for (const s of SUITES) {
  console.log(`\n▶ ${s.name}（${s.file}）`)
  const r = await run(s.file)
  results.push({ ...s, ...r })
}

console.log('\n— 汇总')
for (const r of results) {
  console.log(`  ${r.code === 0 ? '✅' : '❌'} ${r.name.padEnd(20)} ${(r.ms / 1000).toFixed(1)}s`)
}
const failed = results.filter((r) => r.code !== 0)
console.log(`\n${failed.length ? `❌ ${failed.length} 套失败` : '✅ 全部通过'}（共 ${results.length} 套）`)
process.exit(failed.length ? 1 : 0)
