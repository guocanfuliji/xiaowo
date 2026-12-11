/**
 * 收藏 / 对比：纯本地偏好 + 逐条落库
 */
import { Api } from '@/api/index.js'
import { state } from './state.js'
import { toast, push } from './utils.js'

export function toggleFav(id) {
  const i = state.favorites.indexOf(id)
  if (i >= 0) {
    state.favorites.splice(i, 1)
    toast('已取消收藏')
    push(Api.favorites.remove(id), '取消收藏')
  } else {
    if (state.favorites.length >= 20) return toast('收藏夹最多 20 套', 'warn')
    state.favorites.push(id)
    toast('已加入收藏')
    push(Api.favorites.add(id), '收藏')
  }
  return state.favorites.includes(id)
}

export function isFav(id) { return state.favorites.includes(id) }

/** 清空收藏（逐条落库） */
export function clearFavorites() {
  const ids = [...state.favorites]
  if (!ids.length) return
  state.favorites.splice(0, state.favorites.length)
  ids.forEach((id) => push(Api.favorites.remove(id), '清空收藏'))
  toast('已清空收藏夹', 'warn')
}

export function toggleCompare(id) {
  const i = state.compare.indexOf(id)
  if (i >= 0) state.compare.splice(i, 1)
  else {
    if (state.compare.length >= 3) return toast('最多同时对比 3 套房源', 'warn')
    state.compare.push(id)
  }
  toast(state.compare.includes(id) ? '已加入对比' : '已移出对比')
}

export function isCompare(id) { return state.compare.includes(id) }
