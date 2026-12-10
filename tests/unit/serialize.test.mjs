/**
 * 纯函数单元测试（node:test，零依赖）
 *
 * 覆盖对象：server/lib/serialize.js 的序列化映射、server/db/auction.js 的 msOf/BizError。
 * 这些是「最容易写错、又最该被锁定」的纯逻辑：snake_case ↔ camelCase 转换、
 * JSON 列解析、布尔/JSON 回写、金额与时间的边界解析。
 *
 * 运行：node --test tests/unit/  （不需要起数据库或后端）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const toUrl = (p) => pathToFileURL(path.join(ROOT, p)).href
const { fieldOf, rowToObj, rowsToObjs, objToRow, buildInsert, buildUpdate, genId, isClientId, today } =
  await import(toUrl('server/lib/serialize.js'))
const { msOf, BizError } = await import(toUrl('server/db/auction.js'))

/* ---------------- 字段映射：camelCase / 别名 ---------------- */
test('fieldOf：下划线转驼峰', () => {
  assert.equal(fieldOf('owner_id'), 'ownerId')
  assert.equal(fieldOf('current_price'), 'currentPrice')
  assert.equal(fieldOf('bid_count'), 'bidCount')
})

test('fieldOf：命中别名优先于驼峰', () => {
  assert.equal(fieldOf('map_x'), 'x')          // 别名 x
  assert.equal(fieldOf('description'), 'desc') // 别名 desc
  assert.equal(fieldOf('read_flag'), 'read')   // 别名 read
  assert.equal(fieldOf('due_date'), 'due')     // 别名 due
})

/* ---------------- rowToObj：数据库行 → 接口对象 ---------------- */
test('rowToObj：null 返回 null', () => {
  assert.equal(rowToObj('houses', null), null)
})

test('rowToObj：列名转驼峰、JSON 列解析为数组', () => {
  const row = { id: 'H1', owner_id: 'gary', current_price: 800000, tags: '["海景","可贷款"]' }
  const out = rowToObj('houses', row)
  assert.equal(out.id, 'H1')
  assert.equal(out.ownerId, 'gary')
  assert.equal(out.currentPrice, 800000)
  assert.deepEqual(out.tags, ['海景', '可贷款'])
})

test('rowToObj：非 JSON 表的 tags 保持原样（不误解析）', () => {
  const row = { id: 'P1', tags: '["a","b"]' }
  // users 表不在 JSON_COLS 里，tags 是普通字段，不应被 JSON.parse
  const out = rowToObj('users', row)
  assert.equal(out.tags, '["a","b"]')
})

test('rowToObj：JSON 列遇到坏字符串回退为 []', () => {
  const row = { id: 'H1', tags: '{bad json' }
  const out = rowToObj('houses', row)
  assert.deepEqual(out.tags, [])
})

test('rowToObj：JSON 列为 null 回退为 []', () => {
  const out = rowToObj('houses', { id: 'H1', tags: null })
  assert.deepEqual(out.tags, [])
})

test('rowToObj：JSON 列已是对象时原样返回（非字符串）', () => {
  const out = rowToObj('houses', { id: 'H1', tags: ['a'] })
  assert.deepEqual(out.tags, ['a'])
})

/* ---------------- rowsToObjs ---------------- */
test('rowsToObjs：批量映射并保留顺序', () => {
  const rows = [
    { id: 'A', owner_id: 'x' },
    { id: 'B', owner_id: 'y' }
  ]
  const out = rowsToObjs('houses', rows)
  assert.equal(out.length, 2)
  assert.deepEqual(out.map((o) => o.ownerId), ['x', 'y'])
})

/* ---------------- objToRow：接口对象 → 数据库行 ---------------- */
test('objToRow：只取表里存在的列，字段转回 snake_case', () => {
  // auctions 表有 current_price、seller_id 列；houses 表没有 current_price
  const out = objToRow('auctions', { currentPrice: 100, sellerId: 'gary', 不存在的字段: 'x' })
  assert.equal(out.current_price, 100)
  assert.equal(out.seller_id, 'gary')
  assert.equal('不存在的字段' in out, false)
})

test('objToRow：JSON 列回写时 stringify，null/undefined 归一为 []', () => {
  const out = objToRow('houses', { tags: ['a', 'b'], facilities: null })
  assert.equal(out.tags, '["a","b"]')
  assert.equal(out.facilities, '[]')
})

test('objToRow：布尔值转 0/1', () => {
  const out = objToRow('users', { verified: true })
  assert.equal(out.verified, 1)
  const out2 = objToRow('users', { verified: false })
  assert.equal(out2.verified, 0)
})

test('objToRow：别名字段反查回列名（x → map_x）', () => {
  const out = objToRow('houses', { x: 70, y: 33 })
  assert.equal(out.map_x, 70)
  assert.equal(out.map_y, 33)
})

/* ---------------- buildInsert / buildUpdate ---------------- */
test('buildInsert：生成占位符 SQL，参数按表列顺序排列', () => {
  const { sql, params } = buildInsert('users', { name: '小蜗', charId: 'gary' })
  assert.match(sql, /^INSERT INTO users \(/)
  assert.match(sql, /VALUES \(\?, \?\)$/)
  // users 表列顺序：char_id 在 name 之前，所以 charId 的值排在前
  assert.deepEqual(params, ['gary', '小蜗'])
})

test('buildUpdate：排除 where 列，参数末尾追加 whereVal', () => {
  const { sql, params } = buildUpdate('houses', { status: 'sold', price: 99 }, 'id', 'H1')
  assert.match(sql, /^UPDATE houses SET /)
  assert.match(sql, /WHERE id = \?$/)
  // houses 表列顺序：price 在 status 之前，所以更新参数先 price 后 status，最后是 whereVal
  assert.deepEqual(params, [99, 'sold', 'H1'])
})

test('buildUpdate：没有可更新列时返回 null', () => {
  assert.equal(buildUpdate('houses', { id: 'H1' }, 'id', 'H1'), null)
})

/* ---------------- genId / isClientId ---------------- */
test('genId：以指定前缀开头', () => {
  assert.match(genId('U'), /^U/)
  assert.match(genId('P'), /^P/)
})

test('isClientId：合法客户端 id 放行，非法拒绝', () => {
  assert.equal(isClientId('abc-123_XYZ'), true)
  assert.equal(isClientId(''), false)
  assert.equal(isClientId(null), false)
  assert.equal(isClientId('a'), false)        // 太短
  assert.equal(isClientId('x'.repeat(33)), false) // 太长
  assert.equal(isClientId('包含中文'), false)
})

/* ---------------- today ---------------- */
test('today：返回 YYYY-MM-DD 格式', () => {
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/)
})

/* ---------------- msOf：时间解析 ---------------- */
test('msOf：空值返回 0', () => {
  assert.equal(msOf(null), 0)
  assert.equal(msOf(''), 0)
  assert.equal(msOf(undefined), 0)
})

test('msOf：Date 实例返回时间戳', () => {
  const d = new Date('2026-01-01T00:00:00Z')
  assert.equal(msOf(d), d.getTime())
})

test('msOf：带 T 的 ISO 字符串', () => {
  assert.equal(msOf('2026-01-01T00:00:00Z'), Date.parse('2026-01-01T00:00:00Z'))
})

test('msOf：空格分隔的 DATETIME 字符串（SQLite 输出格式）', () => {
  const ms = msOf('2026-01-01 12:30:00')
  assert.equal(ms, Date.parse('2026-01-01T12:30:00'))
})

test('msOf：同一时刻，MySQL 的 Date 与 SQLite 的字符串结果一致', () => {
  const s = '2026-01-01 12:30:00'
  const viaString = msOf(s)
  const viaDate = msOf(new Date('2026-01-01T12:30:00'))
  assert.equal(viaString, viaDate)
})

/* ---------------- BizError ---------------- */
test('BizError：默认状态码 400，可覆盖', () => {
  const e1 = new BizError('参数错')
  assert.equal(e1.status, 400)
  assert.equal(e1.message, '参数错')
  const e2 = new BizError('不存在', 404)
  assert.equal(e2.status, 404)
  assert.ok(e2 instanceof Error)
})
