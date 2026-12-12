/**
 * 房源查询纯函数单测
 *
 * 重点不是「SQL 长什么样」，而是三件容易出错的事：
 *   1) 占位符数量必须和 params 一一对应（错一个就整体错位，还很难从报错看出来）
 *   2) 非法分页参数不能拼出 LIMIT -1 / LIMIT NaN
 *   3) ids 传了但为空，不能退化成「不加条件」变成全表
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_LIMIT, buildHouseFilter, readPage, orderOf } from '../../server/lib/house-query.js'

/** WHERE 里 '?' 的个数，用来和 params 对账 */
const marks = (sql) => (sql.match(/\?/g) || []).length

test('readPage：默认值', () => {
  assert.deepEqual(readPage(), { limit: 0, offset: 0 })
  assert.deepEqual(readPage({}), { limit: 0, offset: 0 })
})

test('readPage：正常分页', () => {
  assert.deepEqual(readPage({ limit: '8' }), { limit: 8, offset: 0 })
  assert.deepEqual(readPage({ limit: '8', offset: '16' }), { limit: 8, offset: 16 })
  assert.deepEqual(readPage({ limit: 8, offset: 16 }), { limit: 8, offset: 16 })
})

test('readPage：limit 夹到上限', () => {
  assert.equal(readPage({ limit: String(MAX_LIMIT + 1) }).limit, MAX_LIMIT)
  assert.equal(readPage({ limit: '9999' }).limit, MAX_LIMIT)
})

test('readPage：非法值当没传，绝不出现负数/Nan', () => {
  for (const limit of ['0', '-3', 'abc', '', 'null', 'undefined', 'NaN']) {
    assert.equal(readPage({ limit }).limit, 0, `limit=${limit}`)
  }
  for (const offset of ['-5', 'abc', '']) {
    assert.equal(readPage({ offset }).offset, 0, `offset=${offset}`)
  }
})

test('readPage：小数取整', () => {
  assert.equal(readPage({ limit: '8.9' }).limit, 8)
  assert.equal(readPage({ offset: '10.7' }).offset, 10)
})

test('buildHouseFilter：空条件不产生 WHERE', () => {
  const r = buildHouseFilter()
  assert.equal(r.whereSql, '')
  assert.deepEqual(r.params, [])
})

test('buildHouseFilter：ids 传了但为空 → 明确查不到，而不是全表', () => {
  for (const ids of ['', '  ', ',,']) {
    const r = buildHouseFilter({ ids })
    assert.equal(r.whereSql, 'WHERE 1 = 0', `ids=${JSON.stringify(ids)}`)
    assert.deepEqual(r.params, [])
  }
})

test('buildHouseFilter：ids 批量与上限', () => {
  const r = buildHouseFilter({ ids: 'H1001, H1003' })
  assert.equal(r.whereSql, 'WHERE id IN (?,?)')
  assert.deepEqual(r.params, ['H1001', 'H1003'])

  const many = Array.from({ length: MAX_LIMIT + 10 }, (_, i) => 'H' + i).join(',')
  const capped = buildHouseFilter({ ids: many })
  assert.equal(marks(capped.whereSql), MAX_LIMIT, '超出上限应截断')
  assert.equal(capped.params.length, MAX_LIMIT)
})

test('buildHouseFilter：tag 用带引号的模糊匹配，避免前缀误命中', () => {
  const r = buildHouseFilter({ tag: '海景' })
  assert.equal(r.whereSql, 'WHERE tags LIKE ?')
  assert.deepEqual(r.params, ['%"海景"%'])
})

test('buildHouseFilter：中文街区名翻成 district IN', () => {
  const r = buildHouseFilter({ q: '水母田' })
  assert.match(r.whereSql, /district IN \(\?\)/)
  assert.ok(r.params.includes('jelly'), '应把「水母田」翻译成 jelly')
  assert.equal(marks(r.whereSql), r.params.length)
})

test('buildHouseFilter：中文房型名翻成 type IN', () => {
  const r = buildHouseFilter({ q: '菠萝屋' })
  assert.match(r.whereSql, /type IN \(\?\)/)
  assert.ok(r.params.includes('pineapple'))
  assert.equal(marks(r.whereSql), r.params.length)
})

test('buildHouseFilter：房东名翻成 owner_id IN', () => {
  const r = buildHouseFilter({ q: '珊迪' })
  assert.match(r.whereSql, /owner_id IN \(\?\)/)
  assert.ok(r.params.includes('sandy'))
  assert.equal(marks(r.whereSql), r.params.length)
})

test('buildHouseFilter：英文关键词只走 LIKE，不拼 IN', () => {
  const r = buildHouseFilter({ q: 'pineapple' })
  assert.doesNotMatch(r.whereSql, /IN \(/)
  assert.equal(r.whereSql, 'WHERE (title LIKE ? OR address LIKE ? OR description LIKE ? OR tags LIKE ?)')
  assert.equal(r.params.length, 4)
})

test('buildHouseFilter：空白关键词忽略', () => {
  assert.equal(buildHouseFilter({ q: '   ' }).whereSql, '')
})

test('buildHouseFilter：多条件用 AND 连接且占位符对账', () => {
  const r = buildHouseFilter({
    district: 'center', type: 'pineapple', trade: 'sale', status: 'available',
    notStatus: 'pending,hidden', featured: '1', rooms: '2', minPrice: '100', maxPrice: '9000',
    tag: '可短租', q: '珊迪', owner: 'krabs'
  })
  assert.equal(marks(r.whereSql), r.params.length)
  assert.ok(r.whereSql.split(' AND ').length >= 8)
  assert.ok(r.params.includes('sale'))
  assert.ok(r.params.includes('available'))
  assert.ok(r.params.includes('pending'))
  assert.ok(r.params.includes('hidden'))
  assert.ok(r.params.includes('krabs'))
})

test('buildHouseFilter：trade 只认 rent / sale', () => {
  assert.ok(buildHouseFilter({ trade: 'sale' }).params.includes('sale'))
  assert.ok(buildHouseFilter({ trade: 'rent' }).params.includes('rent'))
  assert.ok(buildHouseFilter({ trade: '乱写' }).params.includes('rent'), '未知值按 rent 处理')
})

test('buildHouseFilter：featured 只认 1 / true', () => {
  assert.equal(buildHouseFilter({ featured: '1' }).whereSql, 'WHERE featured = 1')
  assert.equal(buildHouseFilter({ featured: 'true' }).whereSql, 'WHERE featured = 1')
  assert.equal(buildHouseFilter({ featured: '0' }).whereSql, '')
})

test('orderOf：已知排序与兜底', () => {
  assert.match(orderOf('priceAsc'), /^price ASC/)
  assert.match(orderOf('rating'), /^rating DESC/)
  assert.match(orderOf('newest'), /created_at DESC/)
  assert.match(orderOf('unknown'), /CASE WHEN status = 'available'/)
  assert.match(orderOf(), /CASE WHEN status = 'available'/, '不传按综合推荐')
})
