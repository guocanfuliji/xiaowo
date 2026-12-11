/**
 * 房源目录：按需加载 + 缓存合并
 *
 * 拆分前：/bootstrap 一次性下发全部房源，state.houses 就是「全量字典」，
 * 首屏体积随房源总量线性增长（18 套演示数据就已经占快照的一半）。
 *
 * 拆分后：state.houses 只是**缓存**，谁用到谁去拉：
 *   - 列表页      loadHouses(query)          分页拉，顺手并进缓存
 *   - 详情页      ensureHouse(id)            拉单条（含 desc / images 等完整字段）
 *   - 账单/租约…  ensureHouses([...ids])      按 id 批量补齐引用
 *   - 只要数量    countHouses(query)          只取 total，不污染缓存
 *
 * 所有读写都走这里，视图层不要直接往 state.houses 里 push/splice（发布/删除见 stores/houses.js）。
 */
import { reactive } from 'vue'
import { Api } from '@/api/index.js'
import { state } from './state.js'

/** 后端单页上限，批量补齐也按这个分批 */
const CHUNK = 60

/** 同 key 的请求复用：一页里 10 个账单引用了同一套房，不该发 10 次 */
const inflight = new Map()

/** 全站房源统计（首页顶部、设置页都用它，避免各自算） */
export const siteCounts = reactive({ total: 0, rent: 0, sale: 0 })

/** 合并进缓存：按 id 去重，后到的覆盖先到的（拉到的数据比缓存新） */
export function mergeHouses(list) {
  if (!Array.isArray(list) || !list.length) return state.houses
  const idx = new Map(state.houses.map((h) => [h.id, h]))
  for (const h of list) if (h && h.id) idx.set(h.id, h)
  state.houses = [...idx.values()]
  return state.houses
}

/** 清空缓存：换账号 / 重置 / 重新 bootstrap 时用 */
export function resetHouseCache() {
  state.houses = []
  inflight.clear()
}

/** 带并发复用的单键请求 */
function once(key, run) {
  if (inflight.has(key)) return inflight.get(key)
  const p = Promise.resolve()
    .then(run)
    .finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

/** 拉一页列表并合并进缓存 */
export async function loadHouses(query = {}) {
  const limit = Math.min(Number(query.limit) || CHUNK, CHUNK)
  const res = await Api.houses.page({ ...query, limit })
  const items = Array.isArray(res.data) ? res.data : []
  mergeHouses(items)
  return { items, total: Number(res.total || 0), hasMore: !!res.hasMore }
}

/** 按 id 批量补齐缓存里缺的房源（引用型页面用：账单 / 租约 / 预约 / 收藏…） */
export async function ensureHouses(ids = []) {
  const want = [...new Set(ids.filter(Boolean))]
  if (!want.length) return []
  const have = new Set(state.houses.map((h) => h.id))
  const missing = want.filter((id) => !have.has(id))

  for (let i = 0; i < missing.length; i += CHUNK) {
    const chunk = missing.slice(i, i + CHUNK)
    const idsParam = chunk.join(',')
    // 拉不到（房源已删）不该让整页报错，所以 catch 掉继续
    const rows = await once('ids:' + idsParam, () => Api.houses.list({ ids: idsParam })).catch(() => [])
    mergeHouses(rows)
  }
  return want.map((id) => state.houses.find((h) => h.id === id)).filter(Boolean)
}

/**
 * 取单套房源的完整数据。
 * force=true 时强制拉最新（详情页要看实时状态和浏览量），否则命中缓存就用缓存。
 */
export async function ensureHouse(id, { force = false } = {}) {
  if (!id) return null
  const cached = state.houses.find((h) => h.id === id)
  if (cached && !force) return cached
  try {
    const row = await once('id:' + id, () => Api.houses.one(id))
    if (row && row.id) mergeHouses([row])
    return row || cached || null
  } catch (e) {
    return cached || null // 拉不到就退回缓存，页面不至于白屏
  }
}

/** 只取符合条件的数量，不往缓存里塞数据 */
export async function countHouses(query = {}) {
  try {
    const res = await Api.houses.page({ ...query, limit: 1 })
    return Number(res.total || 0)
  } catch (e) { return 0 }
}

/** 我发布的房源（我的房源页 / 房东看板） */
export async function ensureMyHouses() {
  const me = state.user?.charId
  if (!me) return { items: [], total: 0 }
  return loadHouses({ owner: me })
}

/** 全站统计：首页「N 套好房」、设置页「房源数据」 */
export async function loadSiteCounts() {
  try {
    const c = await Api.houses.counts()
    Object.assign(siteCounts, {
      total: Number(c?.total || 0),
      rent: Number(c?.rent || 0),
      sale: Number(c?.sale || 0)
    })
  } catch (e) { /* 统计失败保持旧值，不影响主流程 */ }
  return siteCounts
}
