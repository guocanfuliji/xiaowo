/**
 * 图片上传：房屋实拍图 / 自定义头像
 *
 * 不引入 multer 之类的依赖，用 Node 原生能力解析 multipart/form-data，
 * 只接收单个 file 字段，校验类型与大小后写入 server/data/uploads/。
 * 返回可访问的 URL（/uploads/xxx），由 index.js 的 express.static 托管。
 */
import { Router } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { ROOT } from '../config.js'

export const router = Router()

/** 上传目录：运行时数据，不进 git（.gitignore 已排除 server/data） */
export const UPLOAD_DIR = path.join(ROOT, 'server', 'data', 'uploads')

/** 允许的图片类型 → 扩展名 */
const MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
}
const MAX_SIZE = 5 * 1024 * 1024 // 5MB

/**
 * 极简 multipart/form-data 解析：只提取第一个 file 字段。
 * 返回 { filename, contentType, data } 或 null（无文件字段）。
 * 边界来自 Content-Type: multipart/form-data; boundary=----xxx
 */
function parseMultipart(req) {
  const ct = req.headers['content-type'] || ''
  const m = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i)
  if (!m) return null
  const boundary = '--' + (m[1] || m[2]).trim()
  const buf = req.body // express.raw 已把 body 转成 Buffer

  const parts = []
  let pos = 0
  while (true) {
    const start = buf.indexOf(boundary, pos)
    if (start < 0) break
    const headerEnd = buf.indexOf('\r\n\r\n', start)
    if (headerEnd < 0) break
    const nextBoundary = buf.indexOf(boundary, headerEnd + 4)
    if (nextBoundary < 0) break

    const headerText = buf.slice(start + boundary.length, headerEnd).toString('latin1')
    if (headerText.includes('filename=')) {
      const nameM = headerText.match(/name="([^"]*)"/)
      const fileM = headerText.match(/filename="([^"]*)"/)
      const typeM = headerText.match(/Content-Type:\s*([^\r\n]+)/i)
      const data = buf.slice(headerEnd + 4, nextBoundary - 2) // 去掉结尾 \r\n
      parts.push({
        name: nameM ? nameM[1] : 'file',
        filename: fileM ? fileM[1] : 'upload',
        contentType: typeM ? typeM[1].trim() : 'application/octet-stream',
        data
      })
    }
    // 结束标记 boundary-- 时退出
    if (buf.slice(nextBoundary, nextBoundary + boundary.length + 2).toString() === boundary + '--') break
    pos = nextBoundary + boundary.length
  }
  return parts[0] || null
}

router.post('/upload', async (req, res, next) => {
  try {
    const part = parseMultipart(req)
    if (!part || !part.data || part.data.length === 0) {
      return res.status(400).json({ ok: false, error: '没有收到文件，请用 multipart/form-data 的 file 字段上传' })
    }
    if (part.data.length > MAX_SIZE) {
      return res.status(413).json({ ok: false, error: '图片不能超过 5MB' })
    }
    const ext = MIME_EXT[part.contentType]
    if (!ext) {
      return res.status(415).json({ ok: false, error: '仅支持 jpg / png / webp / gif 图片' })
    }
    // 简单魔数校验，防止把脚本改名成 .jpg 传上来
    if (!looksLikeImage(part.data, part.contentType)) {
      return res.status(415).json({ ok: false, error: '文件内容不是有效图片' })
    }

    fs.mkdirSync(UPLOAD_DIR, { recursive: true })
    const name = crypto.randomBytes(8).toString('hex') + ext
    const filePath = path.join(UPLOAD_DIR, name)
    fs.writeFileSync(filePath, part.data)

    res.json({ ok: true, data: { url: '/uploads/' + name, name } })
  } catch (e) { next(e) }
})

/** 按扩展名校验文件头魔数，拦截伪装成图片的非图片文件 */
function looksLikeImage(buf, contentType) {
  if (!buf || buf.length < 4) return false
  if (contentType === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  if (contentType === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  if (contentType === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP'
  if (contentType === 'image/gif') return buf.slice(0, 6).toString() === 'GIF89a' || buf.slice(0, 6).toString() === 'GIF87a'
  return false
}
