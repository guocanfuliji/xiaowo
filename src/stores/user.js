/**
 * 用户域：身份切换 / 头像（含上传）/ 资料 / 重置全部数据
 */
import { Api } from '@/api/index.js'
import { setToken } from '@/api/client.js'
import { state, defaultState, STORAGE_KEY, UI_KEY } from './state.js'
import { charOf, avatarById, avatarOfChar } from '@/data/seed.js'
import { safe, toast, push } from './utils.js'

export function switchChar(charId) {
  state.user.charId = charId
  const c = charOf(charId)
  state.user.name = c.name
  // 换身份时把脸也换成新角色的默认图，否则会出现「名字是派大星、脸是海绵宝宝」
  const av = avatarOfChar(charId)
  state.user.avatar = av ? av.id : ''
  push(Api.user.update({ charId, name: c.name, avatar: state.user.avatar }), '切换身份')
  toast(`已切换身份：${c.name}`)
}

/** 只换脸，不动昵称与身份 */
export function setAvatar(avatarId) {
  const av = avatarById(avatarId)
  if (!av) return
  state.user.avatar = av.id
  push(Api.user.update({ avatar: av.id }), '更换头像')
  toast(`头像已更换：${av.label}`)
}

/** 上传自定义头像：拿到 /uploads/xxx 的 URL 后存进 avatar，并同步后端 */
export async function uploadAvatar(file) {
  const { url } = await Api.upload(file)
  state.user.avatar = url
  push(Api.user.update({ avatar: url }), '上传头像')
  toast('自定义头像已生效')
  return url
}

export function updateUser(patch) {
  Object.assign(state.user, patch)
  push(Api.user.update(patch), '保存资料')
  toast('资料已保存')
}

/* ---------------- 重置 ---------------- */
export function resetAll() {
  safe.del(STORAGE_KEY)
  safe.del(UI_KEY)
  const d = defaultState()
  Object.keys(d).forEach((k) => { state[k] = d[k] })
  push(Api.reset(), '重置数据')
  // 后端重置会清空 sessions，本地 token 留着只会一直 401，这里一并清掉
  setToken('')
  toast('已恢复全部初始数据，请重新登录', 'warn')
}
