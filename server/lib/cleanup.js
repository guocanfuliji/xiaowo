/**
 * 数据清理：删除级联 / 孤儿行回收 / 上传文件垃圾回收
 *
 * 抽成独立模块的原因：这三件事都要「跨表 + 涉及磁盘」，散落在各个路由里
 * 迟早会漏一处（历史遗留：删房源只清了 favorites，reviews/bookings/sale_intents/auctions 全成孤儿）。
 */
import fs from 'node:fs'
import path from 'node:path'
import db from '../db/index.js'
import { UPLOAD_DIR } from '../routes/upload.js'

/** 只认上传接口生成的命名（16 位 hex + 图片扩展名），顺带挡住路径穿越 */
const UPLOAD_NAME_RE = /^[a-f0-9]{16}\.(jpg|png|webp|gif)$/

/** 是否是本系统上传接口产出的图片地址（严格匹配，/uploads/../../x 这类一律不认） */
export const isUploadUrl = (u) =>
  typeof u === 'string' && u.startsWith('/uploads/') && UPLOAD_NAME_RE.test(u.slice('/uploads/'.length))

/** /uploads/xxx.jpg → 绝对路径；非本系统上传的一律返回 null，绝不删别的文件 */
export function uploadPathOf(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return null
  const base = path.basename(url)
  if (!UPLOAD_NAME_RE.test(base)) return null
  return path.join(UPLOAD_DIR, base)
}

/**
 * 删除若干上传文件（传 URL 数组）。
 * 单个文件失败不影响其余，返回实际删除数量。
 */
export function removeUploadFiles(urls) {
  let n = 0
  for (const u of urls || []) {
    const p = uploadPathOf(u)
    if (!p) continue
    try {
      if (fs.existsSync(p)) { fs.rmSync(p, { force: true }); n++ }
    } catch (e) { console.warn('[cleanup] 删除文件失败', p, e.message) }
  }
  return n
}

/**
 * 级联删除一套房源及其全部衍生数据（一个事务内完成）。
 * 不删 leases / bills —— 那是已经发生过的租约与账单，属于历史凭证，删房源不该抹账。
 * 返回各表删除行数，便于接口回显与日志核对。
 */
export async function purgeHouseCascade(houseId) {
  return db.tx(async (conn) => {
    const n = async (sql, params) => {
      const r = await conn.run(sql, params)
      return Number(r?.changes ?? r?.affectedRows ?? 0)
    }
    // bids 先删（外键靠 auction_id，而 auctions 下面就要删了）
    const bids = await n(
      'DELETE FROM bids WHERE auction_id IN (SELECT id FROM auctions WHERE house_id = ?)', [houseId]
    )
    const auctions = await n('DELETE FROM auctions WHERE house_id = ?', [houseId])
    const reviews = await n('DELETE FROM reviews WHERE house_id = ?', [houseId])
    const bookings = await n('DELETE FROM bookings WHERE house_id = ?', [houseId])
    const intents = await n('DELETE FROM sale_intents WHERE house_id = ?', [houseId])
    const favorites = await n('DELETE FROM favorites WHERE house_id = ?', [houseId])
    const houses = await n('DELETE FROM houses WHERE id = ?', [houseId])
    return { bids, auctions, reviews, bookings, intents, favorites, houses }
  })
}

/**
 * 回收历史孤儿行：指向已不存在的房源 / 已不存在的拍卖的残留记录。
 * 老版本删房源只清了 favorites，线上库里大概率已经躺着这类数据，启动时扫一遍。
 * 返回各表清理行数（都为 0 时调用方不必打印）。
 */
export async function purgeOrphanRows() {
  const del = async (label, sql) => {
    const r = await db.run(sql)
    const c = Number(r?.changes ?? r?.affectedRows ?? 0)
    return c > 0 ? { [label]: c } : null
  }
  const parts = await Promise.all([
    del('reviews', 'DELETE FROM reviews WHERE house_id NOT IN (SELECT id FROM houses)'),
    del('bookings', 'DELETE FROM bookings WHERE house_id NOT IN (SELECT id FROM houses)'),
    del('sale_intents', 'DELETE FROM sale_intents WHERE house_id NOT IN (SELECT id FROM houses)'),
    del('favorites', 'DELETE FROM favorites WHERE house_id NOT IN (SELECT id FROM houses)'),
    del('auctions', 'DELETE FROM auctions WHERE house_id NOT IN (SELECT id FROM houses)'),
    // 先删悬空出价，再删悬空拍卖（顺序反了会先删掉 auctions 导致 bids 的判据失效）
    del('bids', 'DELETE FROM bids WHERE auction_id NOT IN (SELECT id FROM auctions)')
  ])
  return Object.assign({}, ...parts.filter(Boolean))
}

/**
 * 上传目录垃圾回收：磁盘上存在、但没有任何记录引用的图片。
 * 只清超过 minAgeMs 的文件，避免把「刚上传、还没点发布」的图误删。
 */
export async function gcUploadFiles({ minAgeMs = 60 * 60 * 1000 } = {}) {
  if (!fs.existsSync(UPLOAD_DIR)) return { scanned: 0, removed: 0 }
  const refs = new Set()
  const houseRows = await db.all('SELECT images FROM houses')
  for (const r of houseRows) {
    let arr = []
    try { arr = JSON.parse(r.images ?? r.IMAGES ?? '[]') } catch (e) { arr = [] }
    if (Array.isArray(arr)) arr.forEach((u) => { const p = uploadPathOf(u); if (p) refs.add(path.basename(p)) })
  }
  const userRows = await db.all('SELECT avatar FROM users')
  for (const r of userRows) {
    const p = uploadPathOf(r.avatar ?? r.AVATAR ?? '')
    if (p) refs.add(path.basename(p))
  }

  const now = Date.now()
  let scanned = 0
  let removed = 0
  for (const name of fs.readdirSync(UPLOAD_DIR)) {
    if (!UPLOAD_NAME_RE.test(name)) continue
    scanned++
    if (refs.has(name)) continue
    const p = path.join(UPLOAD_DIR, name)
    try {
      const st = fs.statSync(p)
      if (now - st.mtimeMs < minAgeMs) continue
      fs.rmSync(p, { force: true })
      removed++
    } catch (e) { console.warn('[cleanup] gc 失败', name, e.message) }
  }
  return { scanned, removed }
}
