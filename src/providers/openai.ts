import type { ApiMessage, Provider, ProviderResult, StreamOptions } from './types.js'
import type { ContentBlock } from '../types.js'
import { genId } from '../types.js'

type OAIMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: OAIToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

type OAIToolCall = {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

/** OpenAI 兼容端点（DeepSeek、Kimi、GLM、vLLM 等都适用），原生 fetch + SSE，零额外依赖 */
export function createOpenAIProvider(opts: { apiKey: string; baseUrl?: string }): Provider {
  const baseUrl = (opts.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '')

  return {
    name: 'openai',
    async stream(o: StreamOptions): Promise<ProviderResult> {
      const body = {
        model: o.model,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: o.maxTokens,
        messages: toOAIMessages(o.system, o.messages),
        ...(o.tools.length > 0 && {
          tools: o.tools.map(t => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.inputSchema },
          })),
        }),
      }
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${opts.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: o.signal,
      })
      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '')
        throw new Error(`API 请求失败 ${res.status}: ${text.slice(0, 500)}`)
      }

      let text = ''
      const toolCalls: Array<{ id: string; name: string; args: string }> = []
      let finishReason: string | null = null
      let usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }

      for await (const data of sseLines(res.body, o.signal)) {
        if (data === '[DONE]') break
        let chunk: any
        try {
          chunk = JSON.parse(data)
        } catch {
          continue
        }
        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens ?? 0,
            outputTokens: chunk.usage.completion_tokens ?? 0,
            cacheReadTokens: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0,
            cacheWriteTokens: 0,
          }
        }
        const choice = chunk.choices?.[0]
        if (!choice) continue
        if (choice.finish_reason) finishReason = choice.finish_reason
        const delta = choice.delta ?? {}
        if (typeof delta.content === 'string' && delta.content) {
          text += delta.content
          o.onEvent?.({ type: 'text_delta', text: delta.content })
        }
        for (const tc of delta.tool_calls ?? []) {
          const idx = tc.index ?? 0
          if (!toolCalls[idx]) toolCalls[idx] = { id: tc.id ?? genId('call'), name: '', args: '' }
          if (tc.id) toolCalls[idx].id = tc.id
          if (tc.function?.name) toolCalls[idx].name += tc.function.name
          if (tc.function?.arguments) toolCalls[idx].args += tc.function.arguments
        }
      }

      const blocks: ContentBlock[] = []
      if (text) blocks.push({ type: 'text', text })
      for (const tc of toolCalls.filter(Boolean)) {
        let input: unknown = {}
        try {
          input = tc.args ? JSON.parse(tc.args) : {}
        } catch {
          input = { __parse_error: tc.args }
        }
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input })
      }
      return {
        blocks,
        usage,
        stopReason: finishReason === 'tool_calls' ? 'tool_use' : finishReason === 'length' ? 'max_tokens' : 'end_turn',
      }
    },
  }
}

/** Anthropic 风格消息 → OpenAI 风格 */
function toOAIMessages(system: string, messages: ApiMessage[]): OAIMessage[] {
  const out: OAIMessage[] = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (typeof m.content === 'string') {
      out.push({ role: m.role, content: m.content })
      continue
    }
    if (m.role === 'assistant') {
      let content = ''
      const toolCalls: OAIToolCall[] = []
      for (const b of m.content) {
        if (b.type === 'text') content += b.text
        else if (b.type === 'tool_use') {
          toolCalls.push({
            id: b.id,
            type: 'function',
            function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
          })
        }
      }
      out.push({ role: 'assistant', content: content || null, ...(toolCalls.length > 0 && { tool_calls: toolCalls }) })
    } else {
      for (const b of m.content) {
        if (b.type === 'tool_result') {
          out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: b.content })
        } else if (b.type === 'text') {
          out.push({ role: 'user', content: b.text })
        }
      }
    }
  }
  return out
}

/** 解析 SSE 流，逐条产出 data 字段 */
async function* sseLines(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  try {
    while (true) {
      if (signal.aborted) throw new Error('aborted')
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      let idx: number
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (line.startsWith('data:')) yield line.slice(5).trim()
      }
    }
  } finally {
    reader.releaseLock()
  }
}
