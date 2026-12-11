/**
 * 状态本体：业务数据 state、界面偏好 ui、房东看板 stats，以及本地持久化。
 * 这里只存放「数据 + 读写落地」，不放任何业务动作（动作见 houses/rental/sale/... 各域模块）。
 */
import { reactive, watch } from 'vue'
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { safe, clone } from './utils.js'
import {
  HOUSES, LEASES, BILLS, BOOKINGS, MESSAGES,
  FRIENDS, REVIEWS, FEEDS, SALE_HOUSES, SALE_INTENTS
} from '@/data/seed.js'

export const STORAGE_KEY = 'xiaowo-state-v2'
export const UI_KEY = 'xiaowo-ui-v2'
const VERSION = 2

export function defaultState() {
  return {
    version: VERSION,
    user: {
      id: 'U1001',
      charId: 'gary',
      avatar: '',
      name: '小蜗',
      phone: '138****6688',
      email: 'gary@bikini.bottom',
      credit: 92,
      member: '珊瑚会员',
      joinedAt: '2024-05-01',
      verified: true
    },
    houses: [...clone(HOUSES), ...clone(SALE_HOUSES)],
    leases: clone(LEASES),
    bills: clone(BILLS),
    bookings: clone(BOOKINGS),
    messages: clone(MESSAGES),
    friends: clone(FRIENDS),
    reviews: clone(REVIEWS),
    feeds: clone(FEEDS),
    saleIntents: clone(SALE_INTENTS),
    auctions: [],
    favorites: ['H1003', 'H1006', 'H1009'],
    compare: ['H1001', 'H1003'],
    decor: {
      theme: 0,
      placed: [
        { uid: 'd1', id: 'sofa', gx: 0, gy: 0 },
        { uid: 'd2', id: 'table', gx: 2, gy: 1 },
        { uid: 'd3', id: 'lamp', gx: 4, gy: 0 },
        { uid: 'd4', id: 'plant', gx: 5, gy: 0 }
      ]
    }
  }
}

function defaultUI() {
  return { collapsed: false, introPlayed: false, density: 'comfortable', notify: true, darkChip: false }
}

function load() {
  const raw = safe.get(STORAGE_KEY)
  if (!raw) return defaultState()
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || parsed.version !== VERSION) return defaultState()
    return { ...defaultState(), ...parsed }
  } catch (e) { return defaultState() }
}

function loadUI() {
  const raw = safe.get(UI_KEY)
  if (!raw) return defaultUI()
  try { return { ...defaultUI(), ...JSON.parse(raw) } } catch (e) { return defaultUI() }
}

export const state = reactive(load())
export const ui = reactive(loadUI())
export { net }

/** 服务端聚合统计（房东看板用），不进 localStorage */
export const stats = reactive({
  loaded: false,
  houses: 0,
  rented: 0,
  rate: 0,
  income: 0,
  views: 0,
  favorites: 0,
  monthly: [],
  topHouses: []
})

export async function loadStats() {
  try {
    const d = await Api.stats()
    Object.assign(stats, d, { loaded: true })
    return d
  } catch (e) {
    stats.loaded = false
    return null
  }
}

/* ---------------- 持久化（离线缓存） ---------------- */
let saveTimer = null
watch(state, () => {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => safe.set(STORAGE_KEY, JSON.stringify(state)), 300)
}, { deep: true })

watch(ui, () => safe.set(UI_KEY, JSON.stringify(ui)), { deep: true })
