/** 核心消息与内容块类型。Gyuan Code 内部的统一消息模型，发送给 API 前经 core/messages.ts 转换。 */

export type TextBlock = { type: 'text'; text: string }

export type ToolUseBlock = {
  type: 'tool_use'
  id: string
  name: string
  input: unknown
}

export type ContentBlock = TextBlock | ToolUseBlock

export type Usage = {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export const emptyUsage = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
})

export type StopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence' | string | null

export type UserMessage = {
  kind: 'user'
  uuid: string
  text: string
  /** prompt 型 slash 命令展开的消息，UI 上显示命令本身而非展开内容 */
  displayText?: string
}

export type AssistantMessage = {
  kind: 'assistant'
  uuid: string
  model: string
  blocks: ContentBlock[]
  usage: Usage
  stopReason: StopReason
}

export type ToolResultMessage = {
  kind: 'tool_result'
  uuid: string
  toolUseId: string
  toolName: string
  /** 回灌给模型的内容 */
  resultForModel: string
  /** 终端上展示的内容（通常更简短） */
  displayResult: string
  isError: boolean
}

/** 仅 UI 展示，不发送给 API（命令输出、压缩边界提示等） */
export type InfoMessage = {
  kind: 'info'
  uuid: string
  text: string
  level: 'info' | 'error'
}

export type GMessage = UserMessage | AssistantMessage | ToolResultMessage | InfoMessage

export type TodoItem = {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}

let counter = 0
export function genId(prefix = 'msg'): string {
  counter += 1
  return `${prefix}_${Date.now().toString(36)}_${counter}_${Math.random().toString(36).slice(2, 8)}`
}
