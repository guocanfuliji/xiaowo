/**
 * 启动载入：从后端拉全量快照 / 设置页的「同步」按钮
 * 单独成模块，是为了打断 state ↔ auction 的循环引用（bootstrap 需要 loadAuctions）。
 */
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { state } from './state.js'
import { resetHouseCache, siteCounts } from './catalog.js'
import { loadAuctions } from './auction.js'
import { toast } from './utils.js'

export async function bootstrap() {
  try {
    const data = await Api.bootstrap()
    if (data.user) state.user = data.user
    // 快照不再带房源：清掉本地缓存（可能是本地种子或上次会话留下的），
    // 由各页面按需加载（见 stores/catalog.js）。旧后端仍下发 houses 时保持兼容。
    if (data.houseCounts) {
      resetHouseCache()
      Object.assign(siteCounts, data.houseCounts)
    } else if (Array.isArray(data.houses)) {
      state.houses = data.houses
    }
    if (Array.isArray(data.leases)) state.leases = data.leases
    if (Array.isArray(data.bills)) state.bills = data.bills
    if (Array.isArray(data.bookings)) state.bookings = data.bookings
    if (Array.isArray(data.messages)) state.messages = data.messages
    if (Array.isArray(data.friends)) state.friends = data.friends
    if (Array.isArray(data.reviews)) state.reviews = data.reviews
    if (Array.isArray(data.feeds)) state.feeds = data.feeds
    if (Array.isArray(data.favorites)) state.favorites = data.favorites
    if (Array.isArray(data.saleIntents)) state.saleIntents = data.saleIntents
    if (data.decor && Array.isArray(data.decor.placed)) state.decor = data.decor

    net.online = true
    net.checked = true
    net.dialect = data.meta?.dialect || ''
    net.connection = data.meta?.dialect === 'mysql' ? 'MySQL' : 'SQLite'
    net.error = ''
    // 拍卖不在 bootstrap 快照里：它有「到点即结束」的时效性，单独拉一次更准
    loadAuctions()
    return true
  } catch (e) {
    net.online = false
    net.checked = true
    net.error = e.message
    return false
  }
}

/** 重新拉取（设置页「同步」用） */
export async function reloadFromServer() {
  const okFlag = await bootstrap()
  toast(okFlag ? '已与服务器同步' : '无法连接服务器，当前为离线数据', okFlag ? 'ok' : 'warn')
  return okFlag
}
