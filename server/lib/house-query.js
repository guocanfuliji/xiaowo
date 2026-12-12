/**
 * 房源查询的纯函数：把 query 翻译成 WHERE / ORDER / LIMIT。
 *
 * 单独成一个模块的理由：这里没有任何 db / express 依赖，边界情况（limit 非法、
 * offset 越界、ids 空集、中文名搜索）可以脱离数据库直接单测。
 */
import { DISTRICTS, HOUSE_TYPES, CHARS, idsMatching } from './dict.js'

/** 单页上限：列表一次最多 60 条，避免 ?limit=99999 把整表拉走 */
export const MAX_LIMIT = 60

/** 排序表达式：recommend 用「可租优先 + 综合分」，其余与首页 SORTS 一一对应 */
export const ORDER_MAP = {
  recommend: "(CASE WHEN status = 'available' THEN 0 ELSE 1 END) ASC, (rating * 30 + views / 60.0 + CASE WHEN featured = 1 THEN 20 ELSE 0 END) DESC, id DESC",
  priceAsc: 'price ASC, id ASC',
  priceDesc: 'price DESC, id ASC',
  areaDesc: 'area DESC, id ASC',
  newest: 'created_at DESC, id DESC',
  rating: 'rating DESC, id DESC'
}

/** 取排序表达式：未知 / 未传 → recommend */
export const orderOf = (sort) => ORDER_MAP[sort] || ORDER_MAP.recommend

/**
 * 筛选条件全部下推到 SQL —— 分页的前提。
 * 本地 filter 之后再 slice 是「假分页」：数据一多照样全表传输。
 */
export function buildHouseFilter(query = {}) {
  const { district, type, trade, status, notStatus, rooms, maxPrice, minPrice, tag, featured, q, ids, owner } = query
  const where = []
  const params = []
  const marks = (n) => new Array(n).fill('?').join(',')

  // 批量按 id 取：收藏 / 账单 / 租约这类只存了 house_id 的地方，用它按需补齐
  // 传了 ids 却解析出空集 → 明确返回空，而不是「不加条件」变成全表
  if (ids !== undefined) {
    const list = String(ids).split(',').map((s) => s.trim()).filter(Boolean).slice(0, MAX_LIMIT)
    if (!list.length) where.push('1 = 0')
    else { where.push(`id IN (${marks(list.length)})`); params.push(...list) }
  }
  if (owner) { where.push('owner_id = ?'); params.push(owner) }

  if (district) { where.push('district = ?'); params.push(district) }
  if (type) { where.push('type = ?'); params.push(type) }
  if (trade) { where.push('trade = ?'); params.push(trade === 'sale' ? 'sale' : 'rent') }
  if (status) { where.push('status = ?'); params.push(status) }
  if (notStatus) {
    const list = String(notStatus).split(',').map((s) => s.trim()).filter(Boolean)
    if (list.length) { where.push(`status NOT IN (${marks(list.length)})`); params.push(...list) }
  }
  if (featured === '1' || featured === 'true') where.push('featured = 1')
  if (rooms) { where.push('rooms >= ?'); params.push(Number(rooms)) }
  if (maxPrice) { where.push('price <= ?'); params.push(Number(maxPrice)) }
  if (minPrice) { where.push('price >= ?'); params.push(Number(minPrice)) }
  // tags 是 JSON 文本数组，用 '"值"' 精确匹配，避免「海景」命中「海景阳台」
  if (tag) { where.push('tags LIKE ?'); params.push(`%"${tag}"%`) }

  if (q) {
    const kw = String(q).trim()
    if (kw) {
      const like = `%${kw}%`
      const parts = ['title LIKE ?', 'address LIKE ?', 'description LIKE ?', 'tags LIKE ?']
      params.push(like, like, like, like)
      // 中文名搜索：用户敲「水母田」「菠萝屋」「珊迪」，库里存的是 id
      const dIds = idsMatching(DISTRICTS, kw)
      if (dIds.length) { parts.push(`district IN (${marks(dIds.length)})`); params.push(...dIds) }
      const tIds = idsMatching(HOUSE_TYPES, kw)
      if (tIds.length) { parts.push(`type IN (${marks(tIds.length)})`); params.push(...tIds) }
      const cIds = idsMatching(CHARS, kw)
      if (cIds.length) { parts.push(`owner_id IN (${marks(cIds.length)})`); params.push(...cIds) }
      where.push('(' + parts.join(' OR ') + ')')
    }
  }

  return { whereSql: where.length ? 'WHERE ' + where.join(' AND ') : '', params }
}

/**
 * 解析分页参数：不传 limit = 全量（兼容旧调用），传了就夹在 1..MAX_LIMIT。
 * 负数 / NaN / 0 一律当「没传」，offset 同理，避免 SQL 里出现 LIMIT -1。
 */
export function readPage(query = {}) {
  const raw = Number(query.limit)
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), MAX_LIMIT) : 0
  const rawOffset = Number(query.offset)
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0
  return { limit, offset }
}
