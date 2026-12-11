/**
 * 房源 / 收藏 / 统计 / 全量快照
 */
import { Router } from 'express'
import db from '../db/index.js'
import { buildInsert, buildUpdate, genId, isClientId, rowToObj, rowsToObjs, today, TABLES } from '../lib/serialize.js'
import { DEMO_USER, DEMO_DECOR } from '../db/init.js'
import { purgeHouseCascade, removeUploadFiles, isUploadUrl } from '../lib/cleanup.js'
import { DISTRICTS, HOUSE_TYPES, CHARS, idsMatching } from '../lib/dict.js'

/** 只保留上传接口产出的图片地址，挡掉任意字符串 / 路径穿越 */
const cleanImages = (v) => (Array.isArray(v) ? v.filter(isUploadUrl).slice(0, 9) : [])

export const router = Router()

/**
 * 当前请求对应的用户 id。
 * 登录态由 attachUser 中间件从 Bearer token 解析后挂在 req.authUserId 上；
 * 没带 token 时回落到演示账号（游客只读，写操作由 index.js 的守卫拦成 401）。
 */
export const currentUserId = (req) => req.authUserId || DEMO_USER.id

/** 业务表里的 owner_id / author_id 存的是角色 id（gary/spongebob…），与种子数据保持一致 */
export async function currentUserCharId(req) {
  const uid = currentUserId(req)
  const row = await db.get('SELECT char_id FROM users WHERE id = ?', [uid])
  return row?.char_id || row?.CHAR_ID || DEMO_USER.charId
}

/** 不把密码哈希暴露给前端 */
export const stripUser = (u) => {
  if (!u) return u
  const { passwordHash, ...rest } = u
  return rest
}

/* ---------------- 全量快照（前端启动一次拉取） ---------------- */
router.get('/bootstrap', async (req, res, next) => {
  try {
    const uid = currentUserId(req)
    const charId = await currentUserCharId(req)
    const [userRow] = [await db.get('SELECT * FROM users WHERE id = ?', [uid])]
    // 房源不再随快照下发：全量下发会让首屏体积随房源总量线性增长。
    // 列表页自己分页拉，详情页按 id 拉，引用型页面按 ids 批量补齐（见前端 stores/catalog.js）。
    // 这里只给统计值，够首页/设置页显示「共 N 套」。
    const houseCounts = await countHouses()
    // 租约 / 账单 / 预约 / 消息都按当前账号过滤：没有这一步，任何账号登录都能看到别人的租金和私信
    const leases = rowsToObjs('leases', await db.all(
      'SELECT * FROM leases WHERE tenant_id = ? OR owner_id = ?', [charId, charId]
    ))
    const bills = rowsToObjs('bills', await db.all(
      'SELECT * FROM bills WHERE user_id = ? ORDER BY due_date DESC', [uid]
    ))
    const bookings = rowsToObjs('bookings', await db.all(
      'SELECT * FROM bookings WHERE user_id = ? ORDER BY visit_date DESC', [uid]
    ))
    const messages = rowsToObjs('messages', await db.all(
      'SELECT * FROM messages WHERE user_id = ? ORDER BY created_at DESC, id DESC', [uid]
    ))
    const friends = rowsToObjs('friends', await db.all('SELECT * FROM friends'))
    const reviews = rowsToObjs('reviews', await db.all('SELECT * FROM reviews ORDER BY review_date DESC'))
    const feeds = rowsToObjs('feeds', await db.all('SELECT * FROM feeds'))
    const favRows = await db.all('SELECT house_id FROM favorites WHERE user_id = ?', [uid])
    const decorRow = await db.get('SELECT * FROM decor_state WHERE user_id = ?', [uid])
    // 售房意向：既可能是「我提交的」，也可能是「我收到的」，一次取全，前端按买卖双方分组
    const saleIntentRows = await db.all(
      'SELECT * FROM sale_intents WHERE buyer_id = ? OR seller_id = ? ORDER BY created_at DESC',
      [charId, charId]
    )

    res.json({
      ok: true,
      data: {
        user: userRow ? stripUser(rowToObj('users', userRow)) : { ...DEMO_USER },
        houseCounts,
        leases,
        bills,
        bookings,
        messages,
        friends,
        reviews,
        feeds,
        favorites: favRows.map((r) => r.house_id || r.HOUSE_ID),
        saleIntents: rowsToObjs('sale_intents', saleIntentRows),
        decor: decorRow ? rowToObj('decor_state', decorRow) : { theme: DEMO_DECOR.theme, placed: DEMO_DECOR.placed },
        meta: { dialect: db.dialect, houses: houseCounts.total, servedAt: new Date().toISOString() }
      }
    })
  } catch (e) { next(e) }
})

/* ---------------- 房源 ---------------- */
/** 单页上限：列表一次最多 60 条，避免 ?limit=99999 把整表拉走 */
const MAX_LIMIT = 60

/** 排序表达式：recommend 用「可租优先 + 综合分」，其余与首页 SORTS 一一对应 */
const ORDER_MAP = {
  recommend: "(CASE WHEN status = 'available' THEN 0 ELSE 1 END) ASC, (rating * 30 + views / 60.0 + CASE WHEN featured = 1 THEN 20 ELSE 0 END) DESC, id DESC",
  priceAsc: 'price ASC, id ASC',
  priceDesc: 'price DESC, id ASC',
  areaDesc: 'area DESC, id ASC',
  newest: 'created_at DESC, id DESC',
  rating: 'rating DESC, id DESC'
}

/**
 * 筛选条件全部下推到 SQL —— 分页的前提。
 * 本地 filter 之后再 slice 是「假分页」：数据一多照样全表传输。
 */
function buildHouseFilter(query = {}) {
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

/** 解析分页参数：不传 limit = 全量（兼容旧调用），传了就夹在 1..60 */
function readPage(query = {}) {
  const raw = Number(query.limit)
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), MAX_LIMIT) : 0
  const rawOffset = Number(query.offset)
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0
  return { limit, offset }
}

router.get('/houses', async (req, res, next) => {
  try {
    const { whereSql, params } = buildHouseFilter(req.query)
    const { limit, offset } = readPage(req.query)
    const order = ORDER_MAP[req.query.sort] || ORDER_MAP.recommend

    // 总数和当页数据各查一次：total 用不上 LIMIT，必须独立统计
    const countRow = await db.get(`SELECT COUNT(*) AS cnt FROM houses ${whereSql}`, params)
    const total = Number(countRow?.cnt ?? countRow?.CNT ?? 0)

    let sql = `SELECT * FROM houses ${whereSql} ORDER BY ${order}`
    const sqlParams = [...params]
    if (limit > 0) { sql += ' LIMIT ? OFFSET ?'; sqlParams.push(limit, offset) }

    const data = rowsToObjs('houses', await db.all(sql, sqlParams))
    res.json({
      ok: true,
      data,
      total,
      limit: limit || total,
      offset: limit ? offset : 0,
      hasMore: limit > 0 ? offset + data.length < total : false
    })
  } catch (e) { next(e) }
})

/** 首页顶部两个数字（可租房源 / 在售房源）与总房源数：不随筛选变化 */
export async function countHouses() {
  const row = await db.get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN trade = 'rent' AND status <> 'pending' THEN 1 ELSE 0 END) AS rent,
            SUM(CASE WHEN trade = 'sale' AND status = 'available' THEN 1 ELSE 0 END) AS sale
       FROM houses`
  )
  const num = (v) => Number(v ?? 0)
  return {
    total: num(row?.total ?? row?.TOTAL),
    rent: num(row?.rent ?? row?.RENT),
    sale: num(row?.sale ?? row?.SALE)
  }
}

router.get('/houses/counts', async (req, res, next) => {
  try {
    res.json({ ok: true, data: await countHouses() })
  } catch (e) { next(e) }
})

router.get('/houses/:id', async (req, res, next) => {
  try {
    const row = await db.get('SELECT * FROM houses WHERE id = ?', [req.params.id])
    if (!row) return res.status(404).json({ ok: false, error: '房源不存在' })
    res.json({ ok: true, data: rowToObj('houses', row) })
  } catch (e) { next(e) }
})

router.post('/houses', async (req, res, next) => {
  try {
    const b = req.body || {}
    const trade = b.trade === 'sale' ? 'sale' : 'rent'
    const miss = []
    if (!b.title?.trim()) miss.push('title')
    if (!b.address?.trim()) miss.push('address')
    if (!(Number(b.price) > 0)) miss.push(trade === 'sale' ? 'price（总价）' : 'price（月租）')
    if (!(Number(b.area) > 0)) miss.push('area')
    if (trade === 'rent' && !b.availableFrom) miss.push('availableFrom')
    if (miss.length) return res.status(400).json({ ok: false, error: '缺少必填字段：' + miss.join(', ') })

    const house = {
      id: isClientId(b.id) ? b.id : genId(trade === 'sale' ? 'HS' : 'H'),
      title: b.title.trim(),
      type: b.type || 'pineapple',
      trade,
      svg: b.svg || 'h-pineapple',
      district: b.district || 'center',
      address: b.address.trim(),
      price: Number(b.price),
      deposit: trade === 'sale' ? 0 : Number(b.deposit) || 0,
      area: Number(b.area),
      rooms: Number(b.rooms) || 1,
      halls: Number(b.halls) || 0,
      baths: Number(b.baths) || 1,
      floor: Number(b.floor) || 1,
      totalFloor: Number(b.totalFloor) || Number(b.floor) || 1,
      orientation: b.orientation || '朝南',
      fit: b.fit || '精装',
      tags: Array.isArray(b.tags) ? b.tags : [],
      facilities: Array.isArray(b.facilities) ? b.facilities : [],
      images: cleanImages(b.images),
      ownerId: await currentUserCharId(req),
      status: 'available',
      availableFrom: b.availableFrom || '',
      minLease: trade === 'sale' ? 0 : Number(b.minLease) || 12,
      views: 0,
      rating: 5,
      reviewCount: 0,
      featured: false,
      x: Number(b.x) || 20 + Math.round(Math.random() * 60),
      y: Number(b.y) || 20 + Math.round(Math.random() * 60),
      desc: b.desc || '',
      createdAt: today()
    }
    const { sql, params } = buildInsert('houses', house)
    await db.run(sql, params)
    await pushMessage(currentUserId(req), 'system', '房源发布成功',
      `你的${trade === 'sale' ? '出售' : '出租'}房源「${house.title}」已通过审核并上架。`)
    res.status(201).json({ ok: true, data: house })
  } catch (e) { next(e) }
})

router.patch('/houses/:id', async (req, res, next) => {
  try {
    const oldRow = await db.get('SELECT * FROM houses WHERE id = ?', [req.params.id])
    if (!oldRow) return res.status(404).json({ ok: false, error: '房源不存在' })
    // 只有房主能改：否则任何登录用户都能改别人的挂牌价 / 状态
    const charId = await currentUserCharId(req)
    if (rowToObj('houses', oldRow).ownerId !== charId) {
      return res.status(403).json({ ok: false, error: '只能修改自己发布的房源' })
    }
    const allowed = {}
    for (const k of ['title', 'price', 'deposit', 'area', 'rooms', 'halls', 'baths', 'floor', 'totalFloor', 'orientation', 'fit', 'tags', 'facilities', 'images', 'status', 'availableFrom', 'minLease', 'desc', 'featured', 'x', 'y', 'trade']) {
      if (req.body[k] !== undefined) allowed[k] = req.body[k]
    }
    if (allowed.images !== undefined) allowed.images = cleanImages(allowed.images)
    const u = buildUpdate('houses', allowed, 'id', req.params.id)
    if (u) await db.run(u.sql, u.params)
    const row = await db.get('SELECT * FROM houses WHERE id = ?', [req.params.id])
    // 替换实拍图时，把被移除的旧图文件一并删掉（更新成功之后才删，避免删了图却没更新成）
    if (Array.isArray(allowed.images)) {
      const before = rowToObj('houses', oldRow).images || []
      const kept = new Set(allowed.images)
      removeUploadFiles(before.filter((x) => !kept.has(x)))
    }
    res.json({ ok: true, data: rowToObj('houses', row) })
  } catch (e) { next(e) }
})

router.delete('/houses/:id', async (req, res, next) => {
  try {
    const id = req.params.id
    const row = await db.get('SELECT * FROM houses WHERE id = ?', [id])
    if (!row) return res.status(404).json({ ok: false, error: '房源不存在' })
    const house = rowToObj('houses', row)

    // 只有房主能删：没有这一步，任何登录用户都能删别人的房源
    const charId = await currentUserCharId(req)
    if (house.ownerId !== charId) return res.status(403).json({ ok: false, error: '只能删除自己发布的房源' })

    // 正在进行中的交易不能一删了之，否则拍卖记录/租约立刻变成孤儿
    const liveAuction = await db.get("SELECT id FROM auctions WHERE house_id = ? AND status = 'live'", [id])
    if (liveAuction) return res.status(409).json({ ok: false, error: '该房源正在拍卖中，请先撤回拍卖再删除' })
    const activeLease = await db.get("SELECT id FROM leases WHERE house_id = ? AND status IN ('pending', 'active')", [id])
    if (activeLease) return res.status(409).json({ ok: false, error: '该房源还有进行中的租约，请先解约再删除' })

    const removed = await purgeHouseCascade(id)
    // 数据库删干净之后再动磁盘：先删文件后失败回滚，就会出现「记录还在、图没了」的坏状态
    const files = removeUploadFiles(house.images)

    res.json({ ok: true, data: { id, removed: { ...removed, files } } })
  } catch (e) { next(e) }
})

router.post('/houses/:id/view', async (req, res, next) => {
  try {
    await db.run('UPDATE houses SET views = views + 1 WHERE id = ?', [req.params.id])
    const row = await db.get('SELECT views FROM houses WHERE id = ?', [req.params.id])
    res.json({ ok: true, data: { views: Number(row?.views ?? 0) } })
  } catch (e) { next(e) }
})

/* ---------------- 收藏 ---------------- */
router.get('/favorites', async (req, res, next) => {
  try {
    const rows = await db.all('SELECT house_id FROM favorites WHERE user_id = ?', [currentUserId(req)])
    res.json({ ok: true, data: rows.map((r) => r.house_id || r.HOUSE_ID) })
  } catch (e) { next(e) }
})

router.put('/favorites/:houseId', async (req, res, next) => {
  try {
    const uid = currentUserId(req)
    const exist = await db.get('SELECT 1 AS x FROM favorites WHERE user_id = ? AND house_id = ?', [uid, req.params.houseId])
    if (!exist) {
      await db.run('INSERT INTO favorites (user_id, house_id) VALUES (?, ?)', [uid, req.params.houseId])
    }
    res.json({ ok: true, data: { houseId: req.params.houseId, favorited: true } })
  } catch (e) { next(e) }
})

router.delete('/favorites/:houseId', async (req, res, next) => {
  try {
    await db.run('DELETE FROM favorites WHERE user_id = ? AND house_id = ?', [currentUserId(req), req.params.houseId])
    res.json({ ok: true, data: { houseId: req.params.houseId, favorited: false } })
  } catch (e) { next(e) }
})

router.delete('/favorites', async (req, res, next) => {
  try {
    await db.run('DELETE FROM favorites WHERE user_id = ?', [currentUserId(req)])
    res.json({ ok: true, data: [] })
  } catch (e) { next(e) }
})

/* ---------------- 房东看板统计 ---------------- */
router.get('/stats/dashboard', async (req, res, next) => {
  try {
    const uid = currentUserId(req)
    const charId = await currentUserCharId(req)
    const mine = rowsToObjs('houses', await db.all('SELECT * FROM houses WHERE owner_id = ?', [charId]))
    const rented = mine.filter((h) => h.status === 'rented')
    const favRows = await db.all('SELECT house_id FROM favorites WHERE user_id = ?', [uid])
    const favSet = new Set(favRows.map((r) => r.house_id || r.HOUSE_ID))

    // 只统计当前用户名下房源产生的账单：归属判断下推到 SQL，避免全表拉取
    const billRows = rowsToObjs('bills', await db.all(
      'SELECT b.* FROM bills b JOIN houses h ON h.id = b.house_id WHERE h.owner_id = ?',
      [charId]
    ))
    const months = []
    const now = new Date()
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      months.push({
        ym,
        label: d.getMonth() + 1 + '月',
        amount: billRows.filter((b) => String(b.due || '').startsWith(ym)).reduce((s, b) => s + Number(b.amount), 0)
      })
    }

    res.json({
      ok: true,
      data: {
        houses: mine.length,
        rented: rented.length,
        rate: mine.length ? Math.round((rented.length / mine.length) * 100) : 0,
        income: rented.reduce((s, h) => s + Number(h.price), 0),
        views: mine.reduce((s, h) => s + Number(h.views), 0),
        favorites: mine.filter((h) => favSet.has(h.id)).length,
        monthly: months,
        topHouses: [...mine].sort((a, b) => b.views - a.views).slice(0, 5).map((h) => ({ id: h.id, title: h.title, views: h.views, price: h.price, rating: h.rating }))
      }
    })
  } catch (e) { next(e) }
})

/* ---------------- 供其他路由复用 ---------------- */
export async function pushMessage(uid, type, title, body) {
  const urow = await db.get('SELECT char_id FROM users WHERE id = ?', [uid])
  const charId = urow?.char_id || urow?.CHAR_ID || 'gary'
  const row = {
    id: genId('M'),
    type,
    fromId: type === 'system' ? 'system' : charId,
    userId: uid,
    title,
    body,
    time: '刚刚',
    read: false,
    createdAt: new Date().toISOString().slice(0, 19).replace('T', ' ')
  }
  const { sql, params } = buildInsert('messages', row)
  await db.run(sql, params)
  return row
}

export { TABLES }
