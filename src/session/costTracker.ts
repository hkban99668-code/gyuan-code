import type { Usage } from '../types.js'
import { priceFor } from '../config/config.js'

type ModelUsage = Usage & { calls: number; costUSD: number }

export class CostTracker {
  private byModel = new Map<string, ModelUsage>()
  private startedAt = Date.now()
  /** 最近一次请求的上下文规模（input + cache tokens），用于 auto-compact 判断 */
  lastContextTokens = 0

  addUsage(model: string, usage: Usage): void {
    const entry = this.byModel.get(model) ?? {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      calls: 0,
      costUSD: 0,
    }
    entry.inputTokens += usage.inputTokens
    entry.outputTokens += usage.outputTokens
    entry.cacheReadTokens += usage.cacheReadTokens
    entry.cacheWriteTokens += usage.cacheWriteTokens
    entry.calls += 1
    const [inP, outP] = priceFor(model)
    entry.costUSD +=
      (usage.inputTokens * inP +
        usage.outputTokens * outP +
        usage.cacheWriteTokens * inP * 1.25 +
        usage.cacheReadTokens * inP * 0.1) /
      1_000_000
    this.byModel.set(model, entry)
    this.lastContextTokens =
      usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens + usage.outputTokens
  }

  totalCost(): number {
    let sum = 0
    for (const u of this.byModel.values()) sum += u.costUSD
    return sum
  }

  summary(): string {
    const mins = Math.round((Date.now() - this.startedAt) / 60_000)
    const lines: string[] = []
    for (const [model, u] of this.byModel) {
      lines.push(
        `  ${model}: ${u.calls} 次请求 · 输入 ${fmt(u.inputTokens)} / 输出 ${fmt(u.outputTokens)}` +
          (u.cacheReadTokens ? ` / 缓存读 ${fmt(u.cacheReadTokens)}` : '') +
          ` · $${u.costUSD.toFixed(4)}`,
      )
    }
    if (lines.length === 0) lines.push('  （本次会话尚未产生 API 调用）')
    lines.push(`  合计：$${this.totalCost().toFixed(4)} · 时长 ${mins} 分钟`)
    return lines.join('\n')
  }
}

function fmt(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}
