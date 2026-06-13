import type { ContentBlock, StopReason, Usage } from '../types.js'

/** 发送给 API 的消息（Anthropic 风格；openai provider 内部自行转换） */
export type ApiMessage = {
  role: 'user' | 'assistant'
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; id: string; name: string; input: unknown }
        | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
      >
}

export type ToolSpec = {
  name: string
  description: string
  inputSchema: Record<string, unknown> // JSON Schema
}

export type ProviderEvent = { type: 'text_delta'; text: string }

export type ProviderResult = {
  blocks: ContentBlock[]
  usage: Usage
  stopReason: StopReason
}

export type StreamOptions = {
  model: string
  system: string
  messages: ApiMessage[]
  tools: ToolSpec[]
  maxTokens: number
  signal: AbortSignal
  onEvent?: (e: ProviderEvent) => void
}

export interface Provider {
  name: string
  stream(opts: StreamOptions): Promise<ProviderResult>
}
