/**
 * 房源域：发布 / 上下架 / 删除 / 浏览量
 */
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { state } from './state.js'
import { houseById } from './derived.js'
import { pushMessage } from './social.js'
import { toast, push } from './utils.js'

/**
 * 发布房源。
 * 改成 async 的原因：id 以前用 `state.houses.length` 拼，缓存不再是全量后必然撞号，
 * 所以在线时等后端生成 id 再跳详情页；离线/后端不可用才退回本地临时 id。
 */
export async function publishHouse(payload) {
  const trade = payload.trade === 'sale' ? 'sale' : 'rent'
  const house = {
    title: payload.title,
    type: payload.type,
    trade,
    svg: payload.svg,
    district: payload.district,
    address: payload.address,
    price: Number(payload.price),
    deposit: trade === 'sale' ? 0 : Number(payload.deposit),
    area: Number(payload.area),
    rooms: Number(payload.rooms),
    halls: Number(payload.halls),
    baths: Number(payload.baths),
    floor: Number(payload.floor),
    totalFloor: Number(payload.totalFloor) || Number(payload.floor),
    orientation: payload.orientation,
    fit: payload.fit,
    tags: payload.tags || [],
    facilities: payload.facilities || [],
    images: payload.images || [],
    ownerId: state.user.charId,
    status: 'available',
    availableFrom: payload.availableFrom || '',
    minLease: trade === 'sale' ? 0 : (Number(payload.minLease) || 12),
    views: 0,
    rating: 5,
    reviewCount: 0,
    featured: false,
    x: 20 + Math.round(Math.random() * 60),
    y: 20 + Math.round(Math.random() * 60),
    desc: payload.desc
  }
  const done = (row) => {
    state.houses.unshift(row)
    pushMessage('system', '房源发布成功', `你的${trade === 'sale' ? '出售' : '出租'}房源「${row.title}」已通过审核并上架。`)
    toast(trade === 'sale' ? '房源已挂牌出售！' : '房源发布成功！')
    return row
  }

  if (!net.online) {
    // 离线演示模式：本地造一个 id，等联网后随同步补录
    return done({ ...house, id: (trade === 'sale' ? 'HS' : 'H') + Date.now().toString(36).toUpperCase() })
  }

  try {
    const saved = await Api.houses.create(house)
    return done({ ...house, ...saved })
  } catch (e) {
    toast(`发布失败：${e.message}`, 'warn')
    return null
  }
}

export function updateHouseStatus(id, status) {
  const h = houseById(id)
  if (!h) return
  h.status = status
  push(Api.houses.update(id, { status }), '房源状态')
  const txt = { available: '已上架', rented: '已标记为已租出', pending: '已下架待审核' }[status] || '已更新'
  toast(`「${h.title}」${txt}`)
}

export async function removeHouse(id) {
  const i = state.houses.findIndex((h) => h.id === id)
  if (i < 0) return false
  const title = state.houses[i].title
  // 后端有「拍卖中 / 有租约不能删」的守卫，必须等服务端确认后再改本地，
  // 否则会被拒了但页面上已经没了，刷新才回来
  if (net.online) {
    try {
      await Api.houses.remove(id)
    } catch (e) {
      toast(e.message || '删除失败', 'warn')
      return false
    }
  }
  const j = state.houses.findIndex((h) => h.id === id)
  if (j >= 0) state.houses.splice(j, 1)
  const f = state.favorites.indexOf(id)
  if (f >= 0) state.favorites.splice(f, 1)
  toast(`已删除房源「${title}」`, 'warn')
  return true
}

export function visitHouse(id) {
  const h = houseById(id)
  if (!h) return
  h.views += 1
  push(Api.houses.view(id), '浏览量')
}
