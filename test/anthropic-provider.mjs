#!/usr/bin/env node
/**
 * 验证默认 Anthropic provider 的真实字节流路径：
 * 起一个假的 Anthropic Messages 端点（官方 SSE 事件协议），让 gyuan 走官方 SDK 连上去，
 * 覆盖：文本增量流、tool_use（input_json_delta 分片累积）、tool_result 回灌后的二次请求、usage 解析。
 */
import http from 'node:http'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert'

const root = path.resolve(import.meta.dirname, '..')
const cli = path.join(root, 'dist', 'cli.js')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gyuan-ant-'))

let requestCount = 0
const received = []
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    received.push({ url: req.url, headers: req.headers, payload: JSON.parse(body) })
    const turn = requestCount++
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const ev = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

    if (turn === 0) {
      // 第一轮：文本 + 一个 tool_use（input 分两片 input_json_delta 传输）
      ev('message_start', {
        type: 'message_start',
        message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude', content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 1 } },
      })
      ev('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '正在' } })
      ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '创建文件…' } })
      ev('content_block_stop', { type: 'content_block_stop', index: 0 })
      ev('content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'Write', input: {} } })
      ev('content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"file_path":"' } })
      ev('content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: `${tmp}/ant.txt","content":"from anthropic\\n"}` } })
      ev('content_block_stop', { type: 'content_block_stop', index: 1 })
      ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } })
      ev('message_stop', { type: 'message_stop' })
    } else {
      ev('message_start', {
        type: 'message_start',
        message: { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude', content: [], stop_reason: null, usage: { input_tokens: 200, output_tokens: 1 } },
      })
      ev('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '文件已创建。' } })
      ev('content_block_stop', { type: 'content_block_stop', index: 0 })
      ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } })
      ev('message_stop', { type: 'message_stop' })
    }
    res.end()
  })
})

await new Promise(resolve => server.listen(0, resolve))
const port = server.address().port

let passed = 0
function ok(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  } catch (e) {
    console.error(`  ✗ ${name}\n${e.stack}`)
    server.close()
    process.exit(1)
  }
}

console.log('Gyuan Code · 默认 Anthropic provider（假 SSE 端点）')

const env = {
  ...process.env,
  GYUAN_PROVIDER: 'anthropic',
  ANTHROPIC_API_KEY: 'sk-ant-test',
  GYUAN_BASE_URL: `http://127.0.0.1:${port}`,
  GYUAN_MODEL: 'claude-sonnet-4-6',
  NO_COLOR: '1',
}

const { stdout, stderr, code } = await new Promise(resolve => {
  const child = spawn(process.execPath, [cli, '-p', '创建一个文件', '--yolo'], { env, cwd: tmp })
  let out = '',
    err = ''
  child.stdout.on('data', d => (out += d))
  child.stderr.on('data', d => (err += d))
  child.on('close', c => resolve({ stdout: out, stderr: err, code: c ?? 1 }))
})
if (code !== 0) console.error(`[debug] code=${code}\n[stdout]\n${stdout}\n[stderr]\n${stderr}`)

ok('退出码为 0', () => assert.strictEqual(code, 0))
ok('流式文本增量正确拼接', () => assert.match(stdout, /正在创建文件…/))
ok('tool_use（input_json_delta 分片）累积后正确执行', () => {
  const f = path.join(tmp, 'ant.txt')
  assert.ok(fs.existsSync(f), 'ant.txt 应被创建')
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'from anthropic\n')
})
ok('tool_result 回灌后产生第二轮最终答复', () => assert.match(stdout, /文件已创建。/))
ok('发生了两轮请求', () => assert.strictEqual(requestCount, 2))
ok('请求带 x-api-key 头', () => assert.ok(received[0].headers['x-api-key'] === 'sk-ant-test'))
ok('system 以数组形式携带 cache_control（缓存断点）', () => {
  const sys = received[0].payload.system
  assert.ok(Array.isArray(sys), 'system 应为数组')
  assert.strictEqual(sys[0].cache_control?.type, 'ephemeral')
})
ok('第二轮请求体含 tool_result（user role）', () => {
  const msgs = received[1].payload.messages
  const hasToolResult = msgs.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result' && b.tool_use_id === 'toolu_1'))
  assert.ok(hasToolResult, '第二轮应回灌 tool_result')
})

console.log(`\n全部通过：${passed} 项`)
server.close()
fs.rmSync(tmp, { recursive: true, force: true })
