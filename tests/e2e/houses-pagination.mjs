/**
 * 房源分页接口自检：分页完整性、筛选下推、排序、边界
 * 用 npm run test:e2e（只跑后端接口，不需要浏览器）
 */
import { API as BASE } from './lib/env.mjs'
let pass = 0, fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, extra) }
}
const get = async (p) => {
  const r = await fetch(BASE + p)
  return { status: r.status, body: await r.json() }
}

console.log('— 分页完整性')
const all = (await get('/houses?trade=rent&notStatus=pending')).body
const total = all.total
ok(all.data.length === total, `不带 limit 返回全量 ${all.data.length}/${total}`)

let collected = [], offset = 0, guard = 0
while (guard++ < 20) {
  const { body } = await get(`/houses?trade=rent&notStatus=pending&sort=newest&limit=8&offset=${offset}`)
  collected.push(...body.data.map((h) => h.id))
  if (!body.hasMore) break
  offset += 8
}
ok(collected.length === total, `翻页收集数 ${collected.length} == total ${total}`)
ok(new Set(collected).size === total, `翻页无重复（唯一 ${new Set(collected).size}）`)
const fullIds = new Set(all.data.map((h) => h.id))
ok(collected.every((id) => fullIds.has(id)) && fullIds.size === total, '翻页集合与全量集合一致')

console.log('— 分页元数据')
const p1 = (await get('/houses?trade=rent&notStatus=pending&limit=8&offset=0')).body
ok(p1.limit === 8 && p1.offset === 0, `limit/offset 回显 ${p1.limit}/${p1.offset}`)
ok(p1.hasMore === (p1.data.length < p1.total), `hasMore 与 total 自洽 ${p1.hasMore}`)
const tail = (await get(`/houses?trade=rent&notStatus=pending&limit=8&offset=${total}`)).body
ok(tail.data.length === 0 && tail.hasMore === false && tail.total === total, '超出末页返回空且 hasMore=false')
const capped = (await get('/houses?limit=9999')).body
ok(capped.limit === 60, `limit 上限夹到 60（实际 ${capped.limit}）`)
const neg = (await get('/houses?limit=-3')).body
ok(neg.data.length === neg.total, 'limit 非法时回落全量')

console.log('— 筛选下推')
const jelly = (await get('/houses?district=jelly&limit=8')).body
ok(jelly.data.every((h) => h.district === 'jelly') && jelly.total === jelly.data.length || jelly.total >= jelly.data.length, `district 筛选 ${jelly.total} 条`)
ok(jelly.data.every((h) => h.district === 'jelly'), 'district 结果全部符合')
const byTag = (await get('/houses?tag=' + encodeURIComponent('可短租'))).body
ok(byTag.data.length > 0 && byTag.data.every((h) => h.tags.includes('可短租')), `tag 精确匹配 ${byTag.total} 条`)
const byQcn = (await get('/houses?q=' + encodeURIComponent('水母田'))).body
ok(byQcn.data.length > 0 && byQcn.data.every((h) => h.district === 'jelly'
  || [h.title, h.address, h.desc, ...(h.tags || [])].some((s) => String(s || '').includes('水母田'))),
  `中文街区名搜索命中 ${byQcn.total} 条`)
const byType = (await get('/houses?q=' + encodeURIComponent('菠萝屋'))).body
ok(byType.data.length > 0 && byType.data.every((h) => h.type === 'pineapple'
  || [h.title, h.address, h.desc, ...(h.tags || [])].some((s) => String(s || '').includes('菠萝屋'))),
  `中文房型名搜索命中 ${byType.total} 条`)
const byOwner = (await get('/houses?q=' + encodeURIComponent('珊迪'))).body
const sandyIds = all.data.filter((h) => h.ownerId === 'sandy').map((h) => h.id)
const ownerHitIds = byOwner.data.map((h) => h.id)
ok(sandyIds.length > 0 && sandyIds.every((id) => ownerHitIds.includes(id)),
  `房东名搜索覆盖其全部房源（${sandyIds.join(',')} ⊂ 命中 ${ownerHitIds.join(',')}）`)
const feat = (await get('/houses?featured=1&limit=4')).body
ok(feat.data.length > 0 && feat.data.every((h) => Boolean(h.featured)) && feat.data.length <= 4,
  `featured 精选 ${feat.total} 条（本页 ${feat.data.length}）`)
const notStatus = (await get('/houses?notStatus=pending')).body
ok(notStatus.data.every((h) => h.status !== 'pending'), 'notStatus 排除 pending')

console.log('— 排序')
const asc = (await get('/houses?sort=priceAsc&limit=60')).body.data.map((h) => h.price)
ok(asc.every((v, i) => i === 0 || asc[i - 1] <= v), 'priceAsc 单调不减')
const desc = (await get('/houses?sort=areaDesc&limit=60')).body.data.map((h) => h.area)
ok(desc.every((v, i) => i === 0 || desc[i - 1] >= v), 'areaDesc 单调不增')
const rec = (await get('/houses?sort=recommend&limit=60')).body.data
const st = rec.map((h) => (h.status === 'available' ? 0 : 1))
ok(st.every((v, i) => i === 0 || st[i - 1] <= v), 'recommend 可租优先')

console.log('— 计数接口')
const c = (await get('/houses/counts')).body.data
ok(c.rent > 0 && c.sale > 0, `counts rent=${c.rent} sale=${c.sale}`)

console.log(`\n结果：${pass} 通过，${fail} 失败`)
process.exit(fail ? 1 : 0)
