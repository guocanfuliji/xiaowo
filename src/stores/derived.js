/**
 * 派生数据：由 state 计算出来的只读视图（computed / 纯函数查询）。
 * 只读不改，业务动作不放在这里。
 */
import { computed } from 'vue'
import { state } from './state.js'
import { charOf, resolveAvatar, DECOR_THEMES } from '@/data/seed.js'

export const me = computed(() => charOf(state.user.charId))

/** 当前账号要渲染的那张脸（自己选的头像 → 角色默认 → null 回落 svg） */
export const myAvatar = computed(() => resolveAvatar(state.user.avatar, state.user.charId))

export const houseById = (id) => state.houses.find((h) => h.id === id) || null
export const availableHouses = computed(() => state.houses.filter((h) => h.status === 'available'))
export const myHouses = computed(() => state.houses.filter((h) => h.ownerId === state.user.charId))
export const favHouses = computed(() => state.favorites.map(houseById).filter(Boolean))
export const compareHouses = computed(() => state.compare.map(houseById).filter(Boolean))

export const unreadCount = computed(() => state.messages.filter((m) => !m.read).length)

export const pendingBookings = computed(() => state.bookings.filter((b) => b.status === 'pending'))
export const unpaidBills = computed(() => state.bills.filter((b) => b.status !== 'paid'))
export const activeLease = computed(() => state.leases.find((l) => l.status === 'active') || null)
export const totalUnpaid = computed(() => unpaidBills.value.reduce((s, b) => s + Number(b.amount), 0))
export const monthlyRent = computed(() => (activeLease.value ? activeLease.value.rent : 0))

export const decorTheme = computed(() => DECOR_THEMES[state.decor.theme || 0] || DECOR_THEMES[0])

/* 售房：挂牌房源与意向（买家 / 卖家两个视角） */
export const saleHouses = computed(() => state.houses.filter((h) => h.trade === 'sale'))
export const mySaleIntents = computed(() => state.saleIntents.filter((i) => i.buyerId === state.user.charId))
export const receivedSaleIntents = computed(() => state.saleIntents.filter((i) => i.sellerId === state.user.charId))
export const pendingReceivedIntents = computed(() => receivedSaleIntents.value.filter((i) => i.status === 'pending'))
