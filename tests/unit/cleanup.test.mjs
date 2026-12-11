/**
 * cleanup 纯函数单测：上传地址校验（路径穿越防线）
 * 运行：npm run test:unit
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '../..')
const { isUploadUrl, uploadPathOf } = await import(pathToFileURL(path.join(ROOT, 'server/lib/cleanup.js')).href)

test('isUploadUrl：正常的上传地址通过', () => {
  assert.equal(isUploadUrl('/uploads/0123456789abcdef.jpg'), true)
  assert.equal(isUploadUrl('/uploads/fedcba9876543210.webp'), true)
  assert.equal(isUploadUrl('/uploads/aaaaaaaaaaaaaaaa.png'), true)
  assert.equal(isUploadUrl('/uploads/bbbbbbbbbbbbbbbb.gif'), true)
})

test('isUploadUrl：路径穿越与伪造一律拒绝', () => {
  assert.equal(isUploadUrl('/uploads/../../etc/passwd'), false)
  assert.equal(isUploadUrl('/uploads/../secret.jpg'), false)
  assert.equal(isUploadUrl('/uploads/sub/dir/aaaaaaaaaaaaaaaa.jpg'), false)
  assert.equal(isUploadUrl('/avatars/spongebob.jpg'), false)
  assert.equal(isUploadUrl('http://evil.com/aaaaaaaaaaaaaaaa.jpg'), false)
  assert.equal(isUploadUrl(''), false)
  assert.equal(isUploadUrl(null), false)
  assert.equal(isUploadUrl(123), false)
})

test('isUploadUrl：扩展名白名单之外一律拒绝', () => {
  assert.equal(isUploadUrl('/uploads/0123456789abcdef.svg'), false)
  assert.equal(isUploadUrl('/uploads/0123456789abcdef.js'), false)
  assert.equal(isUploadUrl('/uploads/0123456789abcdef.exe'), false)
  // 大小写不认（生成时统一小写）
  assert.equal(isUploadUrl('/uploads/0123456789ABCDEF.jpg'), false)
})

test('isUploadUrl：长度不符的命名拒绝（必须 16 位 hex）', () => {
  assert.equal(isUploadUrl('/uploads/abc.jpg'), false)
  assert.equal(isUploadUrl('/uploads/0123456789abcdef0.jpg'), false)
})

test('uploadPathOf：合法地址拼到 uploads 目录，非法返回 null', () => {
  const p = uploadPathOf('/uploads/0123456789abcdef.jpg')
  assert.ok(p && p.endsWith(path.join('uploads', '0123456789abcdef.jpg')))
  assert.equal(uploadPathOf('/uploads/../../etc/passwd'), null)
  assert.equal(uploadPathOf('/avatars/x.jpg'), null)
  assert.equal(uploadPathOf(''), null)
})
