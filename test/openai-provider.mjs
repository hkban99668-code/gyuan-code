#!/usr/bin/env node
/**
 * 验证 OpenAI 兼容 provider 的真实字节流路径：
 * 起一个最小的假 OpenAI 端点（SSE），让 gyuan 以 provider=openai 连上去，
 * 覆盖：文本增量流、tool_calls 跨 chunk 累积、tool_result 回灌后的二次请求、usage 解析。
 */
import http from 'node:http'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert'

const root = path.resolve(import.meta.dirname, '..')
const cli = path.join(root, 'dist', 'cli.js')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gyuan-oai-'))

// —— 假 OpenAI 端点 ——
let requestCount = 0
const received = []
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    const payload = JSON.parse(body)
    received.push(payload)
    const turn = requestCount++
    res.writeHead(200, { 'content-type': 'text/event-stream' })

    const send = obj => res.write(`data: ${JSON.stringify(obj)}\n\n`)
    const base = { id: 'chatcmpl-x', object: 'chat.completion.chunk', model: payload.model }

    if (turn === 0) {
      // 第一轮：流式文本 + 一个分两片传输的 tool_call（验证跨 chunk 累积）
      send({ ...base, choices: [{ index: 0, delta: { content: '正在' }, finish_reason: null }] })
      send({ ...base, choices: [{ index: 0, delta: { content: '创建文件…' }, finish_reason: null }] })
      send({
        ...base,
        choices: [
          {
            index: 0,
            delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'Write', arguments: '{"file_path":"' } }] },
            finish_reason: null,
          },
        ],
      })
      send({
        ...base,
        choices: [
          {
            index: 0,
            delta: { tool_calls: [{ index: 0, function: { arguments: `${tmp}/oai.txt","content":"from openai\\n"}` } }] },
            finish_reason: null,
          },
        ],
      })
      send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })
      send({ ...base, usage: { prompt_tokens: 120, completion_tokens: 18, prompt_tokens_details: { cached_tokens: 0 } } })
    } else {
      // 第二轮：收到 tool_result 后给最终答复
      send({ ...base, choices: [{ index: 0, delta: { content: '文件已创建。' }, finish_reason: null }] })
      send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
      send({ ...base, usage: { prompt_tokens: 200, completion_tokens: 6 } })
    }
    res.write('data: [DONE]\n\n')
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

console.log('Gyuan Code · OpenAI 兼容 provider（假 SSE 端点）')

const env = {
  ...process.env,
  GYUAN_PROVIDER: 'openai',
  GYUAN_BASE_URL: `http://127.0.0.1:${port}/v1`,
  GYUAN_API_KEY: 'sk-test',
  GYUAN_MODEL: 'deepseek-chat',
  NO_COLOR: '1',
}
delete env.ANTHROPIC_API_KEY

// 必须用异步 spawn：假服务器与测试同进程，同步 execFileSync 会阻塞事件循环导致服务器无法应答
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
ok('tool_call 跨 chunk 累积后正确执行（文件落盘）', () => {
  const f = path.join(tmp, 'oai.txt')
  assert.ok(fs.existsSync(f), 'oai.txt 应被创建')
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'from openai\n')
})
ok('tool_result 回灌后产生第二轮最终答复', () => assert.match(stdout, /文件已创建。/))
ok('发生了两轮请求', () => assert.strictEqual(requestCount, 2))
ok('第二轮请求体包含 tool 角色消息（tool_result 正确转 OpenAI 格式）', () => {
  const second = received[1]
  const toolMsg = second.messages.find(m => m.role === 'tool')
  assert.ok(toolMsg, '第二轮应包含 role=tool 的消息')
  assert.strictEqual(toolMsg.tool_call_id, 'call_1')
})
ok('assistant 消息携带 tool_calls（首轮工具调用正确回写历史）', () => {
  const second = received[1]
  const asst = second.messages.find(m => m.role === 'assistant' && m.tool_calls)
  assert.ok(asst, 'assistant 消息应带 tool_calls')
  assert.strictEqual(asst.tool_calls[0].function.name, 'Write')
})
ok('tools 以 OpenAI function 格式传递', () => {
  const first = received[0]
  assert.ok(Array.isArray(first.tools), 'tools 应为数组')
  assert.strictEqual(first.tools[0].type, 'function')
  assert.ok(first.tools.some(t => t.function.name === 'Bash'))
})

console.log(`\n全部通过：${passed} 项`)
server.close()
fs.rmSync(tmp, { recursive: true, force: true })
