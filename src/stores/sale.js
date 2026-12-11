/**
 * 售房域：购房意向的提交 / 接受 / 拒绝 / 撤回
 */
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { state } from './state.js'
import { houseById } from './derived.js'
import { charOf } from '@/data/seed.js'
import { pushMessage } from './social.js'
import { uid, money, toast, push } from './utils.js'

const stamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ')
export const INTENT_TEXT = { pending: '待确认', accepted: '已接受', rejected: '已拒绝', canceled: '已撤回' }

export function submitSaleIntent({ houseId, price, message }) {
  const h = houseById(houseId)
  if (!h) return toast('房源不存在', 'warn')
  if (h.ownerId === state.user.charId) return toast('不能购买自己名下的房源', 'warn')
  if (h.status !== 'available') return toast('该房源当前不可售', 'warn')
  const amount = Math.round(Number(price) * 100) / 100
  if (!(amount > 0)) return toast('请填写出价金额', 'warn')
  if (state.saleIntents.some((i) => i.houseId === houseId && i.buyerId === state.user.charId && i.status === 'pending')) {
    return toast('你已经提交过意向，等房东回应吧', 'warn')
  }

  const temp = {
    id: uid('SI'),
    houseId,
    buyerId: state.user.charId,
    sellerId: h.ownerId,
    price: amount,
    message: message || '',
    status: 'pending',
    createdAt: stamp()
  }
  state.saleIntents.unshift(temp)

  if (net.online) {
    Api.sale.submit(houseId, { price: amount, message: temp.message })
      .then((d) => {
        // 用服务端 id 覆盖本地临时 id，否则后续接受/撤回对不上库里的那一行
        const i = state.saleIntents.findIndex((x) => x.id === temp.id)
        if (i >= 0) state.saleIntents.splice(i, 1, { ...temp, ...d })
      })
      .catch((e) => {
        const i = state.saleIntents.findIndex((x) => x.id === temp.id)
        if (i >= 0) state.saleIntents.splice(i, 1)
        toast('提交失败：' + e.message, 'warn')
      })
  }

  pushMessage('system', '购房意向已提交', `已向 ${charOf(h.ownerId).name} 提交「${h.title}」的购房意向，出价 ${money(amount)}。`)
  toast('购房意向已提交，等房东确认')
  return temp
}

/** 卖家确认成交：意向置 accepted、同房其它意向关闭、房源置 sold —— 与后端一个事务里的动作保持一致 */
export function acceptSaleIntent(id) {
  const it = state.saleIntents.find((x) => x.id === id)
  if (!it) return
  if (it.status !== 'pending') return toast('该意向已处理过', 'warn')

  const snapshot = state.saleIntents.map((x) => ({ id: x.id, status: x.status }))
  const h = houseById(it.houseId)
  const prevHouse = h?.status

  it.status = 'accepted'
  state.saleIntents.forEach((x) => {
    if (x.houseId === it.houseId && x.id !== it.id && x.status === 'pending') x.status = 'rejected'
  })
  if (h) h.status = 'sold'

  if (net.online) {
    Api.sale.accept(id).catch((e) => {
      snapshot.forEach((s) => {
        const t = state.saleIntents.find((x) => x.id === s.id)
        if (t) t.status = s.status
      })
      if (h && prevHouse) h.status = prevHouse
      toast('确认失败：' + e.message, 'warn')
    })
  }

  pushMessage('pay', '已确认购房意向', `「${h?.title || ''}」已接受 ${charOf(it.buyerId).name} 的意向，成交价 ${money(it.price)}。`)
  toast('已接受意向，房源标记为已售')
}

export function rejectSaleIntent(id) {
  const it = state.saleIntents.find((x) => x.id === id)
  if (!it || it.status !== 'pending') return
  it.status = 'rejected'
  push(Api.sale.reject(id), '拒绝意向')
  toast('已拒绝该意向', 'warn')
}

export function cancelSaleIntent(id) {
  const it = state.saleIntents.find((x) => x.id === id)
  if (!it || it.status !== 'pending') return
  it.status = 'canceled'
  push(Api.sale.cancel(id), '撤回意向')
  toast('已撤回购房意向')
}
