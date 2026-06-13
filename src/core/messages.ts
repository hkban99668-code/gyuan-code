import type { GMessage, ToolResultMessage, UserMessage } from '../types.js'
import { genId } from '../types.js'
import type { ApiMessage } from '../providers/types.js'

export function createUserMessage(text: string, displayText?: string): UserMessage {
  return { kind: 'user', uuid: genId('user'), text, displayText }
}

/**
 * 内部消息 → API 消息：
 * - info 消息跳过（仅 UI）
 * - 连续的 tool_result 归并为一条 user 消息（Anthropic 协议要求 tool_result 在 user role 中）
 */
export function toApiMessages(messages: GMessage[]): ApiMessage[] {
  const out: ApiMessage[] = []
  let pendingResults: ToolResultMessage[] = []

  const flushResults = () => {
    if (pendingResults.length === 0) return
    out.push({
      role: 'user',
      content: pendingResults.map(r => ({
        type: 'tool_result' as const,
        tool_use_id: r.toolUseId,
        content: r.resultForModel || '(无输出)',
        ...(r.isError && { is_error: true }),
      })),
    })
    pendingResults = []
  }

  for (const m of messages) {
    switch (m.kind) {
      case 'info':
        break
      case 'tool_result':
        pendingResults.push(m)
        break
      case 'user':
        flushResults()
        out.push({ role: 'user', content: [{ type: 'text', text: m.text }] })
        break
      case 'assistant':
        flushResults()
        out.push({
          role: 'assistant',
          content: m.blocks.map(b =>
            b.type === 'text'
              ? { type: 'text' as const, text: b.text }
              : { type: 'tool_use' as const, id: b.id, name: b.name, input: b.input ?? {} },
          ),
        })
        break
    }
  }
  flushResults()
  return out
}

/** 粗略 token 估算（无 usage 数据时的兜底）：约 4 字符/token */
export function estimateTokens(messages: GMessage[]): number {
  let chars = 0
  for (const m of messages) {
    if (m.kind === 'user') chars += m.text.length
    else if (m.kind === 'assistant') chars += JSON.stringify(m.blocks).length
    else if (m.kind === 'tool_result') chars += m.resultForModel.length
  }
  return Math.round(chars / 4)
}
