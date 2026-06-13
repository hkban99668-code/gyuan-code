import { z } from 'zod'
import type { ToolDef } from './types.js'
import { truncateOutput } from './shell.js'

const schema = z.object({
  command: z.string().describe('要执行的 shell 命令'),
  timeout: z.number().optional().describe('超时毫秒数（默认 120000，最大 600000）'),
})

type In = z.infer<typeof schema>

export const bashTool: ToolDef<In> = {
  name: 'Bash',
  description: [
    '在持久 shell 中执行命令（跨调用保留 cwd 与环境变量）。',
    '- 输出过长会被截断；避免输出大量内容的命令',
    '- 文件读写请优先用 Read/Write/Edit 工具，文件查找用 Glob/Grep 工具',
    '- 不支持交互式命令（如 vim、交互式 git rebase）',
  ].join('\n'),
  schema,
  isReadOnly: () => false,
  displayCall: input => `Bash(${input.command.length > 80 ? input.command.slice(0, 80) + '…' : input.command})`,
  ruleForAlways: input => {
    const word = input.command.trim().split(/\s+/)[0] ?? ''
    return word ? `Bash(${word} *)` : 'Bash'
  },
  call: async (input, ctx) => {
    const { output, exitCode, timedOut } = await ctx.shell.exec(input.command, input.timeout, ctx.signal)
    const body = truncateOutput(output) || '(无输出)'
    const isError = exitCode !== 0
    return {
      resultForModel: isError ? `${body}\n[exit code: ${exitCode}]` : body,
      displayResult: timedOut ? body : body.length > 600 ? body.slice(0, 600) + '\n…' : body,
      isError,
    }
  },
}
