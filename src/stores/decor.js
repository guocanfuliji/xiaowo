/**
 * 装修：摆放 / 移动 / 移除家具与换主题（400ms 节流落库）
 */
import { Api } from '@/api/index.js'
import { net } from '@/api/client.js'
import { state } from './state.js'
import { uid, toast } from './utils.js'

let decorTimer = null
function pushDecor() {
  if (!net.online) return
  clearTimeout(decorTimer)
  decorTimer = setTimeout(() => {
    Api.decor.save({ theme: state.decor.theme, placed: state.decor.placed })
      .catch((e) => toast('装修方案同步失败：' + e.message, 'warn'))
  }, 400)
}

export function placeFurniture(fid, gx, gy) {
  state.decor.placed.push({ uid: uid('d'), id: fid, gx, gy })
  pushDecor()
}

export function moveFurniture(uid2, gx, gy) {
  const f = state.decor.placed.find((x) => x.uid === uid2)
  if (f) { f.gx = gx; f.gy = gy; pushDecor() }
}

export function removeFurniture(uid2) {
  const i = state.decor.placed.findIndex((x) => x.uid === uid2)
  if (i >= 0) { state.decor.placed.splice(i, 1); pushDecor() }
}

export function setDecorTheme(i) { state.decor.theme = i; pushDecor() }

export function clearDecor() {
  state.decor.placed.splice(0, state.decor.placed.length)
  pushDecor()
}
