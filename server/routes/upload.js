/**
 * 图片上传：房屋实拍图 / 自定义头像
 *
 * 不引入 multer，用 Node 原生能力解析 multipart/form-data，只接收单个 file 字段。
 * 收到后一律用 sharp 重编码（不存原图）：
 *   - 最长边压到 1600px（不放大小图），转 webp 质量 82
 *   - 自动按 EXIF 旋正，并丢弃 EXIF/GPS（顺手解决「拍照带定位」的隐私问题）
 *   - GIF 保留动画转 animated webp；若转出来比原图还大，则回退存原图
 * 返回可访问的 URL（/uploads/xxx.webp），由 index.js 的 express.static 托管。
 */
import { Router } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import sharp from 'sharp'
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
const MAX_SIZE = 5 * 1024 * 1024 // 5MB（输入体积上限）
const MAX_EDGE = 1600 // 输出最长边
const WEBP_QUALITY = 82
const MAX_PIXELS = 50 * 1e6 // 5000 万像素上限，挡解压炸弹

/**
 * 极简 multipart/form-data 解析：只提取第一个 file 字段。
 * 返回 { filename, contentType, data } 或 null（无文件字段）。
 */
function parseMultipart(req) {
  const ct = req.headers['content-type'] || ''
  const m = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i)
  if (!m) return null
  const boundary = '--' + (m[1] || m[2]).trim()
  const buf = req.body // express.raw 已把 body 转成 Buffer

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
      return {
        name: nameM ? nameM[1] : 'file',
        filename: fileM ? fileM[1] : 'upload',
        contentType: typeM ? typeM[1].trim() : 'application/octet-stream',
        data
      }
    }
    if (buf.slice(nextBoundary, nextBoundary + boundary.length + 2).toString() === boundary + '--') break
    pos = nextBoundary + boundary.length
  }
  return null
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
    // 魔数校验在解码之前做，明显不是图片的直接拒，省得让 sharp 白跑一趟
    if (!looksLikeImage(part.data, part.contentType)) {
      return res.status(415).json({ ok: false, error: '文件内容不是有效图片' })
    }

    const encoded = await reencode(part.data, part.contentType)
    if (!encoded) {
      return res.status(400).json({ ok: false, error: '图片解析失败，请换一张试试' })
    }

    fs.mkdirSync(UPLOAD_DIR, { recursive: true })
    const name = crypto.randomBytes(8).toString('hex') + encoded.ext
    fs.writeFileSync(path.join(UPLOAD_DIR, name), encoded.buffer)

    res.json({
      ok: true,
      data: {
        url: '/uploads/' + name,
        name,
        bytes: encoded.buffer.length,
        originalBytes: part.data.length,
        width: encoded.width,
        height: encoded.height
      }
    })
  } catch (e) { next(e) }
})

/**
 * 重编码：转 webp + 限边 + 去元数据。
 * 返回 { buffer, ext, width, height }；无法解析时返回 null。
 */
async function reencode(buf, contentType) {
  const isGif = contentType === 'image/gif'
  try {
    const img = sharp(buf, {
      animated: isGif,               // GIF 逐帧处理，保留动画
      limitInputPixels: MAX_PIXELS,  // 挡「小文件解压成巨图」的炸弹
      failOn: 'error'
    })
    const meta = await img.metadata()
    const out = await img
      .rotate()                                    // 按 EXIF 方向旋正（之后 EXIF 就被丢掉了）
      .resize({
        width: MAX_EDGE,
        height: MAX_EDGE,
        fit: 'inside',                             // 等比缩，放在 1600 的框里
        withoutEnlargement: true                   // 小图不放大
      })
      .webp({ quality: WEBP_QUALITY, effort: 4 })
      .toBuffer()

    // GIF 转 animated webp 有时反而更大（调色板少、帧多），这时保留原图更划算
    if (isGif && out.length >= buf.length) {
      return { buffer: buf, ext: '.gif', width: meta.width, height: meta.height }
    }
    // 算出输出的实际尺寸（resize 后的宽高，多帧时取第一帧）
    const outMeta = await sharp(out, { animated: isGif }).metadata()
    return {
      buffer: out,
      ext: '.webp',
      width: outMeta.width || meta.width,
      height: outMeta.height || meta.height
    }
  } catch (e) {
    return null
  }
}

/** 按扩展名校验文件头魔数，拦截伪装成图片的非图片文件 */
function looksLikeImage(buf, contentType) {
  if (!buf || buf.length < 4) return false
  if (contentType === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  if (contentType === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  if (contentType === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP'
  if (contentType === 'image/gif') return buf.slice(0, 6).toString() === 'GIF89a' || buf.slice(0, 6).toString() === 'GIF87a'
  return false
}
