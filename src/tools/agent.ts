import { z } from 'zod'
import type { ToolDef } from './types.js'

const schema = z.object({
  description: z.string().describe('任务的简短描述（3-5 个词）'),
  prompt: z.string().describe('交给子代理执行的完整任务说明，需自包含'),
})

type In = z.infer<typeof schema>

export const agentTool: ToolDef<In> = {
  name: 'Agent',
  description: [
    '派出一个子代理执行独立子任务（如大范围搜索代码、多文件勘察），其最终回复作为结果返回。',
    '- 子代理拥有 Read/Glob/Grep/Bash 等工具，但与主会话上下文隔离，prompt 必须自包含',
    '- 适合需要大量中间读取、只需要结论的任务；不适合需要与用户交互的任务',
  ].join('\n'),
  schema,
  isReadOnly: () => false, // 子代理可能执行 Bash，不视为只读
  displayCall: input => `Agent(${input.description})`,
  ruleForAlways: () => 'Agent',
  call: async (input, ctx) => {
    if (!ctx.runSubagent) {
      return { resultForModel: '当前会话未启用子代理', isError: true }
    }
    try {
      const result = await ctx.runSubagent(input.prompt)
      return { resultForModel: result || '(子代理无输出)', displayResult: `子代理完成：${input.description}` }
    } catch (e) {
      return { resultForModel: `子代理执行失败：${(e as Error).message}`, isError: true }
    }
  },
}
