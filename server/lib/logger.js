/**
 * 极简日志：一行一条，带 traceId，方便把「用户报障」和「服务端日志」对上。
 *
 * 没引 winston/pino —— 这个项目只要能在终端里 grep 出「那个 traceId 的请求」就够了。
 * 级别用 LOG_LEVEL 控制（debug/info/warn/error），默认 info。
 */
import { randomBytes } from 'node:crypto'

const ORDER = { debug: 10, info: 20, warn: 30, error: 40 }
const MIN = ORDER[String(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? ORDER.info

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 23)

function emit(level, parts) {
  if (ORDER[level] < MIN) return
  const line = `${stamp()} ${level.toUpperCase().padEnd(5)} ${parts.filter(Boolean).join(' ')}`
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export const logger = {
  debug: (...parts) => emit('debug', parts),
  info: (...parts) => emit('info', parts),
  warn: (...parts) => emit('warn', parts),
  error: (...parts) => emit('error', parts)
}

/** 8 位十六进制：短到能一眼读完，又足够区分同一秒内的并发请求 */
export const newTraceId = () => randomBytes(4).toString('hex')

/** 日志里别把查询串整段打出来（q 是用户输入，可能很长），超过 80 字符截断 */
export const briefUrl = (url = '') => (url.length > 80 ? url.slice(0, 77) + '...' : url)
