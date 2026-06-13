import { z } from 'zod'
import type { ToolDef } from './types.js'

const schema = z.object({
  todos: z
    .array(
      z.object({
        content: z.string().describe('任务内容'),
        status: z.enum(['pending', 'in_progress', 'completed']).describe('任务状态'),
      }),
    )
    .describe('完整的任务列表（整体替换）'),
})

type In = z.infer<typeof schema>

export const todoTool: ToolDef<In> = {
  name: 'TodoWrite',
  description:
    '维护当前会话的任务清单（整体替换）。多步骤任务开始时创建清单，开始做某项时标记 in_progress，完成后立即标记 completed。',
  schema,
  isReadOnly: () => true, // 只改会话内状态，不触碰文件系统
  displayCall: input => `TodoWrite(${input.todos.length} 项)`,
  call: async (input, ctx) => {
    ctx.todos.splice(0, ctx.todos.length, ...input.todos)
    const done = input.todos.filter(t => t.status === 'completed').length
    return {
      resultForModel: `任务清单已更新（${done}/${input.todos.length} 完成）`,
      displayResult: `${done}/${input.todos.length} 完成`,
    }
  },
}
