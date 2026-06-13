import type { Session } from '../session/session.js'
import { INIT_PROMPT } from '../core/systemPrompt.js'
import { allTools } from '../tools/index.js'
import { saveGlobalConfig } from '../config/config.js'

export type CommandContext = {
  session: Session
  /** 在终端追加一条提示信息 */
  addInfo: (text: string, level?: 'info' | 'error') => void
  /** 清空对话（API 上下文 + 屏幕） */
  clearMessages: () => void
  /** 以用户消息身份提交一段 prompt（display 为屏幕上显示的内容） */
  submitPrompt: (prompt: string, display: string) => void
  exit: () => void
}

export type SlashCommand = {
  name: string
  description: string
  aliases?: string[]
  run: (args: string, ctx: CommandContext) => void | Promise<void>
}

export const commands: SlashCommand[] = [
  {
    name: 'help',
    description: '显示可用命令与基本用法',
    run: (_args, ctx) => {
      const lines = commands.map(c => `  /${c.name.padEnd(10)} ${c.description}`)
      ctx.addInfo(
        `Gyuan Code 命令：\n${lines.join('\n')}\n\n快捷键：Enter 发送 · ↑/↓ 历史 · Esc 中断 · Ctrl+C 清空/退出 · Ctrl+D 退出`,
      )
    },
  },
  {
    name: 'clear',
    description: '清空对话上下文，开始新话题',
    run: (_args, ctx) => {
      ctx.clearMessages()
      ctx.addInfo('对话已清空')
    },
  },
  {
    name: 'model',
    description: '查看或切换模型，如 /model claude-opus-4-8',
    run: (args, ctx) => {
      const name = args.trim()
      if (!name) {
        ctx.addInfo(
          `当前模型：${ctx.session.model}（provider: ${ctx.session.providerName}）\n` +
            `切换：/model <模型名>，加 --save 写入全局配置\n` +
            `常用：claude-sonnet-4-6 · claude-opus-4-8 · claude-haiku-4-5-20251001`,
        )
        return
      }
      const save = name.includes('--save')
      const model = name.replace('--save', '').trim()
      ctx.session.model = model
      if (save) saveGlobalConfig({ model })
      ctx.addInfo(`模型已切换为 ${model}${save ? '（已写入全局配置）' : '（仅本次会话）'}`)
    },
  },
  {
    name: 'cost',
    description: '显示本次会话的 token 用量与费用',
    run: (_args, ctx) => {
      ctx.addInfo(`本次会话用量：\n${ctx.session.costTracker.summary()}`)
    },
  },
  {
    name: 'compact',
    description: '把对话历史压缩成摘要，释放上下文空间',
    run: async (_args, ctx) => {
      if (ctx.session.messages.length === 0) {
        ctx.addInfo('当前没有可压缩的对话')
        return
      }
      ctx.addInfo('压缩中…')
      try {
        const before = await ctx.session.compact(new AbortController().signal)
        ctx.addInfo(`✻ 上下文压缩完成（${before} 条消息 → 1 条摘要）`)
      } catch (e) {
        ctx.addInfo(`压缩失败：${(e as Error).message}`, 'error')
      }
    },
  },
  {
    name: 'tools',
    description: '列出可用工具',
    run: (_args, ctx) => {
      const lines = allTools.map(t => `  ${t.name.padEnd(10)} ${t.description.split('\n')[0]}`)
      ctx.addInfo(`可用工具：\n${lines.join('\n')}`)
    },
  },
  {
    name: 'init',
    description: '分析当前仓库，生成 GYUAN.md 项目记忆',
    run: (_args, ctx) => {
      ctx.submitPrompt(INIT_PROMPT, '/init')
    },
  },
  {
    name: 'exit',
    description: '退出 Gyuan Code',
    aliases: ['quit'],
    run: (_args, ctx) => {
      ctx.exit()
    },
  },
]

export function findCommand(name: string): SlashCommand | undefined {
  return commands.find(c => c.name === name || c.aliases?.includes(name))
}
