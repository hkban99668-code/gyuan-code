#!/usr/bin/env node
import { program } from 'commander'
import React from 'react'
import { render } from 'ink'
import { createSession, type Session } from './session/session.js'
import { createUserMessage } from './core/messages.js'
import type { PermissionMode } from './tools/types.js'
import type { ProviderName } from './config/config.js'
import { App } from './ui/App.js'
import { VERSION } from './version.js'

program
  .name('gyuan')
  .description('Gyuan Code — 终端 AI 编程助手')
  .version(VERSION, '-v, --version')
  .argument('[prompt...]', '初始提示词')
  .option('-p, --print', '非交互模式：执行后打印结果并退出')
  .option('-m, --model <model>', '指定模型')
  .option('--provider <name>', 'anthropic | openai | mock')
  .option('--base-url <url>', 'API base URL（OpenAI 兼容端点或 Anthropic 代理）')
  .option('--api-key <key>', 'API key（优先级低于环境变量）')
  .option('--yolo', '跳过所有权限确认（危险，自担风险）')
  .option('--accept-edits', '自动批准文件编辑类操作')
  .option('-c, --continue', '续接当前目录的上次会话')
  .option('--max-turns <n>', 'print 模式最大代理轮数', '40')
  .parse()

const opts = program.opts()
const promptArg = program.args.join(' ').trim()

const permissionMode: PermissionMode = opts.yolo ? 'bypass' : opts.acceptEdits ? 'acceptEdits' : 'default'

const session = createSession({
  cwd: process.cwd(),
  permissionMode,
  model: opts.model,
  provider: opts.provider as ProviderName | undefined,
  baseUrl: opts.baseUrl,
  apiKey: opts.apiKey,
  maxTurns: opts.print ? parseInt(opts.maxTurns, 10) : undefined,
  continueLast: Boolean(opts.continue),
})

if (opts.print) {
  await runPrintMode(session, promptArg)
} else {
  if (!process.stdin.isTTY) {
    console.error('当前不是交互终端。非交互场景请使用：gyuan -p "你的任务"')
    process.exit(1)
  }
  const { waitUntilExit } = render(<App session={session} initialPrompt={promptArg || undefined} />, {
    exitOnCtrlC: false,
  })
  await waitUntilExit()
  console.log(`\n本次会话用量：\n${session.costTracker.summary()}`)
  process.exit(0)
}

async function runPrintMode(s: Session, prompt: string): Promise<void> {
  if (!prompt) {
    console.error('print 模式需要提供提示词：gyuan -p "你的任务"')
    process.exit(1)
  }
  if (s.notice) console.error(`[gyuan] ${s.notice}`)
  s.messages.push(createUserMessage(prompt))

  const ac = new AbortController()
  process.on('SIGINT', () => ac.abort())

  let hadError = false
  const requestPermission = async (req: { display: string }) => {
    console.error(`[gyuan] 权限请求已自动拒绝：${req.display}（print 模式加 --yolo 可放行）`)
    return 'deny' as const
  }

  for await (const ev of s.runQuery(requestPermission, ac.signal)) {
    switch (ev.type) {
      case 'assistant_delta':
        process.stdout.write(ev.text)
        break
      case 'assistant_message':
        if (ev.message.blocks.some(b => b.type === 'text')) process.stdout.write('\n')
        break
      case 'tool_start':
        console.error(`[tool] ${ev.display}`)
        break
      case 'tool_result': {
        const first = ev.message.displayResult.split('\n')[0] ?? ''
        console.error(`[tool] ⎿ ${ev.message.isError ? '✗ ' : ''}${first.slice(0, 160)}`)
        break
      }
      case 'info':
        console.error(`[gyuan] ${ev.message.text}`)
        if (ev.message.level === 'error') hadError = true
        break
    }
  }
  s.save()
  s.dispose()
  process.exit(hadError ? 1 : 0)
}
