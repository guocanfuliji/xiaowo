/**
 * 租务域：看房预约 / 租约签约退租 / 账单支付
 */
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { state } from './state.js'
import { houseById } from './derived.js'
import { charOf } from '@/data/seed.js'
import { pushMessage } from './social.js'
import { uid, money, toast, push } from './utils.js'

/* ---------------- 预约 ---------------- */
export function addBooking({ houseId, date, time, note }) {
  const dup = state.bookings.some((b) => b.houseId === houseId && b.date === date && b.status === 'pending')
  if (dup) return toast('该房源该时段已预约过了', 'warn')
  const h = houseById(houseId)
  const b = {
    id: uid('K'),
    houseId,
    date,
    time,
    agentId: h ? h.ownerId : 'spongebob',
    status: 'pending',
    note: note || '',
    createdAt: new Date().toISOString().slice(0, 10)
  }
  state.bookings.unshift(b)
  if (net.online) {
    Api.bookings.create(b).catch((e) => {
      const i = state.bookings.findIndex((x) => x.id === b.id)
      if (i >= 0) state.bookings.splice(i, 1)
      toast('预约失败：' + e.message, 'warn')
    })
  }
  pushMessage('house', '预约提交成功', `已向 ${charOf(b.agentId).name} 提交 ${date} ${time} 的看房预约，等待确认。`)
  toast('预约提交成功，等待房东确认')
  return b
}

export function setBookingStatus(id, status) {
  const b = state.bookings.find((x) => x.id === id)
  if (!b) return
  b.status = status
  push(Api.bookings.update(id, status), '预约状态')
  toast(status === 'done' ? '已完成看房' : status === 'canceled' ? '已取消预约' : '预约已恢复待确认')
}

/* ---------------- 租约 ---------------- */
export function signLease(leaseId) {
  const l = state.leases.find((x) => x.id === leaseId)
  if (!l) return
  l.status = 'active'
  l.signedAt = new Date().toISOString().slice(0, 10)
  push(Api.leases.sign(leaseId), '签约')
  pushMessage('system', '租约已生效', `「${houseById(l.houseId)?.title || ''}」的租约已完成电子签约。`)
  toast('电子签约完成，租约已生效')
}

export function terminateLease(leaseId) {
  const l = state.leases.find((x) => x.id === leaseId)
  if (!l) return
  l.status = 'ended'
  const h = houseById(l.houseId)
  if (h) h.status = 'available'
  push(Api.leases.terminate(leaseId), '退租')
  toast('已提交退租申请', 'warn')
}

/* ---------------- 账单 ---------------- */
export function payBill(id, method = '贝壳支付') {
  const b = state.bills.find((x) => x.id === id)
  if (!b || b.status === 'paid') return
  b.status = 'paid'
  b.paidAt = new Date().toISOString().slice(0, 10)
  b.method = method
  push(Api.bills.pay(id, method), '账单支付')
  pushMessage('pay', '支付成功', `${b.type}（${b.period}）${money(b.amount)} 已通过${method}支付。`)
  toast(`支付成功 ${money(b.amount)}`)
}

export function addBill(payload) {
  const b = { id: uid('B'), status: 'unpaid', ...payload }
  state.bills.unshift(b)
  push(Api.bills.create(b), '新增账单')
  toast('已新增账单')
  return b
}
