import type { GMessage, Usage } from '../types.js'
import type { Provider } from '../providers/types.js'
import { createUserMessage, toApiMessages } from './messages.js'

const COMPACT_INSTRUCTION = `请把以上整段对话压缩成一份摘要，用于替换对话历史继续工作。必须保留：
1. 用户的目标与所有明确要求
2. 已经完成的步骤与结论
3. 涉及的关键文件路径、函数名与已做的代码改动要点
4. 当前进行中的事项与下一步计划
5. 重要的约束、坑、用户偏好
直接输出摘要内容，不要客套。`

export async function compactConversation(opts: {
  messages: GMessage[]
  provider: Provider
  model: string
  maxTokens: number
  signal: AbortSignal
}): Promise<{ newMessages: GMessage[]; usage: Usage }> {
  const api = toApiMessages(opts.messages)
  api.push({ role: 'user', content: [{ type: 'text', text: COMPACT_INSTRUCTION }] })
  const res = await opts.provider.stream({
    model: opts.model,
    system: '你是负责压缩对话上下文的助手，输出信息密度高的工作摘要。',
    messages: api,
    tools: [],
    maxTokens: opts.maxTokens,
    signal: opts.signal,
  })
  const summary = res.blocks
    .filter(b => b.type === 'text')
    .map(b => (b.type === 'text' ? b.text : ''))
    .join('')
    .trim()
  if (!summary) throw new Error('压缩失败：模型未返回摘要')
  const newMessages: GMessage[] = [
    createUserMessage(
      `[上下文已压缩] 以下是此前对话的完整摘要，请基于它继续工作：\n\n${summary}`,
    ),
  ]
  return { newMessages, usage: res.usage }
}
