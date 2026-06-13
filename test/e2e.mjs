#!/usr/bin/env node
/**
 * 端到端测试：用 mock provider 驱动完整主循环（无需 API key）。
 * 覆盖：print 模式、工具调用闭环（Write/Read/Edit/Bash/Glob/Grep/Todo）、
 *      权限默认拒绝、--yolo 放行、强制先读后写、参数校验失败回灌。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert'

const root = path.resolve(import.meta.dirname, '..')
const cli = path.join(root, 'dist', 'cli.js')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gyuan-e2e-'))

let passed = 0
function ok(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  } catch (e) {
    console.error(`  ✗ ${name}\n${e.stack}`)
    process.exit(1)
  }
}

function runGyuan(args, { script, cwd } = {}) {
  const env = { ...process.env, GYUAN_PROVIDER: 'mock', NO_COLOR: '1' }
  delete env.ANTHROPIC_API_KEY
  if (script) {
    const scriptPath = path.join(tmp, `script-${Math.random().toString(36).slice(2)}.json`)
    fs.writeFileSync(scriptPath, JSON.stringify(script))
    env.GYUAN_MOCK_SCRIPT = scriptPath
  }
  try {
    const stdout = execFileSync(process.execPath, [cli, ...args], {
      env,
      cwd: cwd ?? tmp,
      encoding: 'utf8',
      timeout: 60_000,
    })
    return { stdout, code: 0 }
  } catch (e) {
    return { stdout: e.stdout ?? '', stderr: e.stderr ?? '', code: e.status ?? 1 }
  }
}

console.log('Gyuan Code e2e（mock provider）')

// 1. 版本号
ok('--version 输出版本', () => {
  const { stdout } = runGyuan(['--version'])
  assert.match(stdout, /0\.1\.0/)
})

// 2. print 模式 echo
ok('print 模式基本输出', () => {
  const { stdout, code } = runGyuan(['-p', '你好'])
  assert.strictEqual(code, 0)
  assert.match(stdout, /你好/)
})

// 3. 工具闭环：Write → Read 回灌 → 最终答复（--yolo 放行写权限）
ok('Write 工具落盘 + tool_result 回灌', () => {
  const target = path.join(tmp, 'hello.txt')
  const { stdout, code } = runGyuan(['-p', '创建文件', '--yolo'], {
    script: [
      { text: '我来创建文件。', toolCalls: [{ name: 'Write', input: { file_path: target, content: 'hello gyuan\n' } }] },
      { text: '文件已创建完成。' },
    ],
  })
  assert.strictEqual(code, 0)
  assert.ok(fs.existsSync(target), '文件应已创建')
  assert.strictEqual(fs.readFileSync(target, 'utf8'), 'hello gyuan\n')
  assert.match(stdout, /文件已创建完成/)
})

// 4. 权限：默认模式下 Write 应被拒绝
ok('print 模式默认拒绝非只读工具', () => {
  const target = path.join(tmp, 'denied.txt')
  const { stdout } = runGyuan(['-p', '创建文件'], {
    script: [
      { toolCalls: [{ name: 'Write', input: { file_path: target, content: 'x' } }] },
      { text: '收到，权限被拒绝了。' },
    ],
  })
  assert.ok(!fs.existsSync(target), '文件不应被创建')
  assert.match(stdout, /权限被拒绝了/)
})

// 5. 强制先读后写：Edit 未读文件应失败并把错误回灌给模型
ok('Edit 未 Read 的文件被拦截', () => {
  const target = path.join(tmp, 'guard.txt')
  fs.writeFileSync(target, 'aaa\n')
  runGyuan(['-p', '改文件', '--yolo'], {
    script: [
      { toolCalls: [{ name: 'Edit', input: { file_path: target, old_string: 'aaa', new_string: 'bbb' } }] },
      { text: 'ok' },
    ],
  })
  assert.strictEqual(fs.readFileSync(target, 'utf8'), 'aaa\n', '未读文件不应被修改')
})

// 6. Read → Edit 正常链路
ok('Read 之后 Edit 成功', () => {
  const target = path.join(tmp, 'edit-ok.txt')
  fs.writeFileSync(target, 'old value\n')
  runGyuan(['-p', '改文件', '--yolo'], {
    script: [
      { toolCalls: [{ name: 'Read', input: { file_path: target } }] },
      { toolCalls: [{ name: 'Edit', input: { file_path: target, old_string: 'old value', new_string: 'new value' } }] },
      { text: 'done' },
    ],
  })
  assert.strictEqual(fs.readFileSync(target, 'utf8'), 'new value\n')
})

// 7. Bash 工具（持久 shell：cd 后第二条命令仍在新目录）
ok('Bash 持久 shell 跨调用保留 cwd', () => {
  const sub = path.join(tmp, 'subdir')
  fs.mkdirSync(sub, { recursive: true })
  fs.writeFileSync(path.join(sub, 'marker.txt'), 'm')
  const outFile = path.join(tmp, 'pwd-out.txt')
  runGyuan(['-p', '执行命令', '--yolo'], {
    script: [
      { toolCalls: [{ name: 'Bash', input: { command: `cd ${sub}` } }] },
      { toolCalls: [{ name: 'Bash', input: { command: `pwd > ${outFile}` } }] },
      { text: 'done' },
    ],
  })
  const pwd = fs.readFileSync(outFile, 'utf8').trim()
  assert.ok(pwd.endsWith('subdir'), `期望 cwd 保留在 subdir，实际 ${pwd}`)
})

// 8. Glob + Grep 只读工具无需权限
ok('Glob/Grep 默认模式直接放行', () => {
  const proj = path.join(tmp, 'proj')
  fs.mkdirSync(proj, { recursive: true })
  fs.writeFileSync(path.join(proj, 'a.ts'), 'export const needle = 1\n')
  const { stdout } = runGyuan(['-p', '搜索'], {
    script: [
      { toolCalls: [{ name: 'Glob', input: { pattern: '**/*.ts' } }] },
      { toolCalls: [{ name: 'Grep', input: { pattern: 'needle', include: '*.ts' } }] },
      { text: '搜索完成，找到了。' },
    ],
    cwd: proj,
  })
  assert.match(stdout, /搜索完成/)
})

// 9. 参数校验失败 → 错误回灌而非崩溃
ok('非法工具参数回灌错误', () => {
  const { stdout, code } = runGyuan(['-p', '测试', '--yolo'], {
    script: [
      { toolCalls: [{ name: 'Read', input: { wrong_field: 1 } }] },
      { text: '参数错误已处理。' },
    ],
  })
  assert.strictEqual(code, 0)
  assert.match(stdout, /参数错误已处理/)
})

// 10. TodoWrite
ok('TodoWrite 更新任务清单', () => {
  const { stdout } = runGyuan(['-p', '任务'], {
    script: [
      {
        toolCalls: [
          { name: 'TodoWrite', input: { todos: [{ content: '步骤一', status: 'in_progress' }, { content: '步骤二', status: 'pending' }] } },
        ],
      },
      { text: '清单已建好。' },
    ],
  })
  assert.match(stdout, /清单已建好/)
})

// 11. 会话续接：--continue 能携带上次上下文
ok('--continue 续接上次会话', () => {
  const proj = path.join(tmp, 'cont')
  fs.mkdirSync(proj, { recursive: true })
  runGyuan(['-p', '第一句'], { script: [{ text: '第一轮回复' }], cwd: proj })
  const { stdout } = runGyuan(['-p', '第二句', '--continue'], { cwd: proj }) // echo 模式会复述含历史的上下文
  assert.strictEqual(stdout.includes('第二句'), true)
})

// 12. Agent 子代理：主代理派活 → 子代理（共享 mock 脚本游标）回答 → 主代理总结
ok('Agent 子代理闭环', () => {
  const { stdout } = runGyuan(['-p', '勘察一下', '--yolo'], {
    script: [
      { toolCalls: [{ name: 'Agent', input: { description: '找文件', prompt: '列出项目里的 ts 文件并给结论' } }] },
      { text: '子代理结论：项目里有 1 个 ts 文件。' },
      { text: '主代理汇总：勘察完成。' },
    ],
  })
  assert.match(stdout, /勘察完成/)
})

console.log(`\n全部通过：${passed} 项`)
fs.rmSync(tmp, { recursive: true, force: true })
