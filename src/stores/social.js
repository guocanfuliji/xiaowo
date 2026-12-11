/**
 * 社交域：评价 / 动态点赞 / 站内消息 / 好友
 */
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { state } from './state.js'
import { houseById } from './derived.js'
import { charOf } from '@/data/seed.js'
import { uid, toast, push } from './utils.js'

/** 消息单独拉取：站内通知由服务端写入（出价被超越、拍卖成交），bootstrap 快照里那份只代表启动那一刻 */
export async function loadMessages(q = {}) {
  try {
    const list = await Api.messages.list(q)
    if (Array.isArray(list) && !q.type) state.messages = list
    return list
  } catch (e) {
    return null
  }
}

/** 本地插入一条站内消息（各业务动作成功后调用） */
export function pushMessage(type, title, body) {
  state.messages.unshift({
    id: uid('M'),
    type,
    fromId: type === 'system' ? 'system' : state.user.charId,
    title,
    body,
    time: '刚刚',
    read: false
  })
}

export function markAllRead() {
  state.messages.forEach((m) => { m.read = true })
  push(Api.messages.readAll(), '标记已读')
  toast('全部消息已标记为已读')
}

export function markRead(id) {
  const m = state.messages.find((x) => x.id === id)
  if (m && !m.read) {
    m.read = true
    push(Api.messages.read(id), '标记已读')
  }
}

export function removeMessage(id) {
  const i = state.messages.findIndex((m) => m.id === id)
  if (i >= 0) {
    state.messages.splice(i, 1)
    push(Api.messages.remove(id), '删除消息')
  }
}

/* ---------------- 评价 / 动态 ---------------- */
export function addReview({ houseId, rating, content, tags }) {
  const r = {
    id: uid('R'),
    houseId,
    authorId: state.user.charId,
    rating: Number(rating),
    content,
    tags: tags || [],
    date: new Date().toISOString().slice(0, 10)
  }
  state.reviews.unshift(r)
  const h = houseById(houseId)
  if (h) {
    const list = state.reviews.filter((x) => x.houseId === houseId)
    h.reviewCount = list.length
    h.rating = Number((list.reduce((s, x) => s + x.rating, 0) / list.length).toFixed(1))
  }
  push(Api.reviews.create(r), '发布评价')
  toast('评价已发布，感谢反馈！')
  return r
}

export function likeFeed(id) {
  const f = state.feeds.find((x) => x.id === id)
  if (!f) return
  f.likes += 1
  push(Api.feeds.like(id), '点赞')
}

/* ---------------- 好友 ---------------- */
export function toggleFriendRelation(id) {
  const f = state.friends.find((x) => x.id === id)
  if (!f) return
  f.relation = f.relation === '好友' ? '邻居' : '好友'
  push(Api.friends.update(id, { relation: f.relation }), '好友关系')
  toast(`${charOf(f.charId).name} 已设为${f.relation}`)
}

export function removeFriend(id) {
  const i = state.friends.findIndex((f) => f.id === id)
  if (i >= 0) {
    const name = charOf(state.friends[i].charId).name
    state.friends.splice(i, 1)
    push(Api.friends.remove(id), '移除好友')
    toast(`已移除 ${name}`, 'warn')
  }
}
