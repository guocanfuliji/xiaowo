/**
 * 通用工具：本地存储 / 金额格式化 / 轻提示 / 乐观更新的后台同步
 * 这一层不依赖任何业务模块，其余 stores 都可以放心引用。
 */
import { net } from '@/api/client.js'

export const safe = {
  get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
  set(k, v) { try { localStorage.setItem(k, v) } catch (e) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k) } catch (e) { /* ignore */ } }
}

export const clone = (v) => JSON.parse(JSON.stringify(v))

/** 生成前端临时 id（服务端回写后会覆盖） */
export const uid = (p) => p + '-' + Math.random().toString(36).slice(2, 8)

export const money = (n) =>
  '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

export function toast(msg, type = 'ok') {
  const host = document.getElementById('xw-toast')
  if (!host) return
  const el = document.createElement('div')
  el.className = 'xw-toast xw-toast--' + type
  el.textContent = msg
  host.appendChild(el)
  setTimeout(() => el.classList.add('is-in'), 10)
  setTimeout(() => {
    el.classList.remove('is-in')
    setTimeout(() => el.remove(), 320)
  }, 2200)
}

/**
 * 乐观更新后的后台同步：失败只提示，不阻塞交互。
 * 注意它不负责回滚 —— 需要回滚的场景（如删房源、接受意向）应自己 await 后再改本地。
 */
export function push(promise, label = '操作') {
  if (!net.online) return
  Promise.resolve(promise).catch((e) => {
    const needLogin = /请先登录/.test(e.message || '')
    toast(needLogin ? `${label}需要先登录，点右上角「未登录」即可登录` : `${label}同步失败：${e.message}`, 'warn')
    console.warn('[sync]', label, e.message)
  })
}
