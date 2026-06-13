import Anthropic from '@anthropic-ai/sdk'
import type { Provider, ProviderResult, StreamOptions } from './types.js'
import type { ContentBlock } from '../types.js'

export function createAnthropicProvider(opts: { apiKey: string; baseUrl?: string }): Provider {
  const client = new Anthropic({
    apiKey: opts.apiKey,
    baseURL: opts.baseUrl,
    maxRetries: 3,
  })

  return {
    name: 'anthropic',
    async stream(o: StreamOptions): Promise<ProviderResult> {
      const stream = client.messages.stream(
        {
          model: o.model,
          max_tokens: o.maxTokens,
          // system prompt 是每轮请求的稳定前缀，挂 cache 断点能省大头 input 费用
          system: [{ type: 'text' as const, text: o.system, cache_control: { type: 'ephemeral' as const } }],
          messages: o.messages as Anthropic.MessageParam[],
          tools: o.tools.map(t => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
          })),
        },
        { signal: o.signal },
      )
      if (o.onEvent) {
        stream.on('text', text => o.onEvent!({ type: 'text_delta', text }))
      }
      const final = await stream.finalMessage()
      const blocks: ContentBlock[] = []
      for (const b of final.content) {
        if (b.type === 'text') blocks.push({ type: 'text', text: b.text })
        else if (b.type === 'tool_use') blocks.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input })
      }
      return {
        blocks,
        usage: {
          inputTokens: final.usage.input_tokens,
          outputTokens: final.usage.output_tokens,
          cacheReadTokens: final.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: final.usage.cache_creation_input_tokens ?? 0,
        },
        stopReason: final.stop_reason,
      }
    },
  }
}
