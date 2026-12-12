/**
 * E2E 公共环境
 *
 * 地址与浏览器路径都允许用环境变量覆盖，换机器 / 换端口不用改代码：
 *   API_BASE=http://127.0.0.1:3001  WEB_BASE=http://127.0.0.1:5173  CHROME_PATH=...
 */
const trim = (s) => String(s || '').replace(/\/+$/, '')

export const WEB = trim(process.env.WEB_BASE || 'http://127.0.0.1:5173')
export const API = trim(process.env.API_BASE || 'http://127.0.0.1:3001') + '/api'
/** 前端是 hash 路由：拼页面统一用 BASE + '/map' */
export const BASE = WEB + '/#'
/** 整页地址（不带 hash） */
export const ROOT = WEB + '/'
export const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
