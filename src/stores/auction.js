/**
 * 法拍房：场次列表 / 我在领先的 / 我挂拍的 / 单独拉取 / 出价
 * 拍卖有时效性（到点即结束），数据不走 bootstrap 离线快照，每次单独拉。
 */
import { computed } from 'vue'
import { Api } from '@/api/index.js'
import { state } from './state.js'
import { loadMessages } from './social.js'

export const liveAuctions = computed(() => state.auctions.filter((a) => a.status === 'live'))
export const leadingAuctions = computed(() => liveAuctions.value.filter((a) => a.currentBidder === state.user.charId))
export const myAuctions = computed(() => state.auctions.filter((a) => a.sellerId === state.user.charId))

/** 拍卖数据单独拉取：它有时效性（到点即结束），不放进 bootstrap 的离线快照里 */
export async function loadAuctions(q = {}) {
  try {
    const d = await Api.auctions.list(q)
    const scoped = q.scope || q.status || q.district
    if (!scoped) state.auctions = d.items
    return d
  } catch (e) {
    return null
  }
}

/** 出价：服务端是唯一裁判，成功后就地用返回结果替换，不做乐观更新（价格不能猜） */
export async function submitBid(auctionId, price) {
  const out = await Api.auctions.bid(auctionId, price)
  const idx = state.auctions.findIndex((a) => a.id === auctionId)
  if (idx >= 0) state.auctions.splice(idx, 1, { ...state.auctions[idx], ...out.auction, bids: undefined })
  // 出价成功服务端会写一条站内消息，顺手把消息列表拉新，侧栏红点跟着亮
  loadMessages()
  return out
}
