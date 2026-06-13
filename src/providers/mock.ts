import fs from 'node:fs'
import type { Provider, ProviderResult, StreamOptions } from './types.js'
import type { ContentBlock } from '../types.js'
import { genId } from '../types.js'

type MockTurn = {
  text?: string
  toolCalls?: Array<{ name: string; input: unknown }>
}

/**
 * 确定性 mock provider：无需 API key 即可端到端验证主循环、工具执行与权限系统。
 * - 设置 GYUAN_MOCK_SCRIPT=<json文件> 时按脚本逐轮回放（数组元素见 MockTurn）
 * - 未设脚本时为回声模式：复述用户输入
 */
export function createMockProvider(): Provider {
  let script: MockTurn[] | null = null
  let cursor = 0
  const scriptPath = process.env.GYUAN_MOCK_SCRIPT
  if (scriptPath) {
    script = JSON.parse(fs.readFileSync(scriptPath, 'utf8'))
  }

  return {
    name: 'mock',
    async stream(o: StreamOptions): Promise<ProviderResult> {
      const turn: MockTurn = script
        ? (script[cursor++] ?? { text: '(mock 脚本已耗尽)' })
        : { text: echoOf(o) }

      const blocks: ContentBlock[] = []
      if (turn.text) {
        // 模拟流式：按词切分逐段发送
        for (const piece of turn.text.split(/(?<=\s)/)) {
          o.onEvent?.({ type: 'text_delta', text: piece })
          await new Promise(r => setTimeout(r, 2))
        }
        blocks.push({ type: 'text', text: turn.text })
      }
      for (const tc of turn.toolCalls ?? []) {
        blocks.push({ type: 'tool_use', id: genId('toolu'), name: tc.name, input: tc.input })
      }
      const approxIn = JSON.stringify(o.messages).length / 4
      return {
        blocks,
        usage: {
          inputTokens: Math.round(approxIn),
          outputTokens: Math.round(JSON.stringify(blocks).length / 4),
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        stopReason: turn.toolCalls?.length ? 'tool_use' : 'end_turn',
      }
    },
  }
}

function echoOf(o: StreamOptions): string {
  const last = o.messages[o.messages.length - 1]
  const text =
    typeof last?.content === 'string'
      ? last.content
      : (last?.content ?? [])
          .map(b => (b.type === 'text' ? b.text : b.type === 'tool_result' ? `[tool_result] ${b.content.slice(0, 200)}` : ''))
          .join(' ')
  return `（mock 回声）收到：${text.slice(0, 300)}\n\n当前为 mock provider，设置 ANTHROPIC_API_KEY 或 GYUAN_BASE_URL+GYUAN_API_KEY 后可接入真实模型。`
}
