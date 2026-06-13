import { zodToJsonSchema } from 'zod-to-json-schema'
import type { AssistantMessage, GMessage, InfoMessage, ToolResultMessage, ToolUseBlock } from '../types.js'
import { genId } from '../types.js'
import type { Provider, ProviderEvent, ToolSpec } from '../providers/types.js'
import type { AnyTool, ToolContext } from '../tools/types.js'
import { findTool } from '../tools/index.js'
import { checkPermission, ruleForAlways } from '../permissions/permissions.js'
import type { CostTracker } from '../session/costTracker.js'
import { AsyncQueue } from '../utils/asyncQueue.js'
import { toApiMessages } from './messages.js'
import { compactConversation } from './compact.js'

export type QueryEvent =
  | { type: 'assistant_delta'; text: string }
  | { type: 'assistant_message'; message: AssistantMessage }
  | { type: 'tool_start'; toolUseId: string; display: string }
  | { type: 'tool_result'; message: ToolResultMessage }
  | { type: 'info'; message: InfoMessage }

export type PermissionRequest = {
  toolName: string
  display: string
  input: unknown
  suggestRule: string
}

export type PermissionRequester = (req: PermissionRequest) => Promise<'allow' | 'always' | 'deny'>

export type QueryOptions = {
  /** 规范对话历史（含最新用户消息）。query 会就地追加/压缩替换 —— 这是 API 上下文的唯一权威来源。 */
  messages: GMessage[]
  provider: Provider
  model: string
  system: string
  maxTokens: number
  contextWindow: number
  tools: AnyTool[]
  toolCtx: ToolContext
  allowRules: string[]
  onAllowAlways: (rule: string) => void
  requestPermission: PermissionRequester
  costTracker: CostTracker
  maxTurns?: number
}

const AUTO_COMPACT_RATIO = 0.8

export async function* query(opts: QueryOptions): AsyncGenerator<QueryEvent> {
  const { messages, toolCtx, costTracker } = opts
  const maxTurns = opts.maxTurns ?? 100
  const toolSpecs: ToolSpec[] = opts.tools.map(t => ({
    name: t.name,
    description: t.description,
    inputSchema: zodToJsonSchema(t.schema, { $refStrategy: 'none' }) as Record<string, unknown>,
  }))
  let compactedThisQuery = false

  for (let turn = 0; turn < maxTurns; turn++) {
    if (toolCtx.signal.aborted) {
      yield info('已中断', 'error')
      return
    }

    // —— 自动压缩 ——
    if (
      !compactedThisQuery &&
      costTracker.lastContextTokens > AUTO_COMPACT_RATIO * opts.contextWindow
    ) {
      compactedThisQuery = true
      yield info(`上下文已达 ${costTracker.lastContextTokens} tokens，自动压缩中…`)
      try {
        const { newMessages, usage } = await compactConversation({
          messages,
          provider: opts.provider,
          model: opts.model,
          maxTokens: opts.maxTokens,
          signal: toolCtx.signal,
        })
        costTracker.addUsage(opts.model, usage)
        costTracker.lastContextTokens = 0
        messages.splice(0, messages.length, ...newMessages)
        yield info('✻ 上下文压缩完成')
      } catch (e) {
        yield info(`自动压缩失败（继续原上下文）：${(e as Error).message}`, 'error')
      }
    }

    // —— 调用模型（流式） ——
    const queue = new AsyncQueue<ProviderEvent>()
    const resultPromise = opts.provider.stream({
      model: opts.model,
      system: opts.system,
      messages: toApiMessages(messages),
      tools: toolSpecs,
      maxTokens: opts.maxTokens,
      signal: toolCtx.signal,
      onEvent: e => queue.push(e),
    })
    resultPromise.then(
      () => queue.close(),
      () => queue.close(),
    )
    for await (const e of queue) {
      if (e.type === 'text_delta') yield { type: 'assistant_delta', text: e.text }
    }

    let result
    try {
      result = await resultPromise
    } catch (e) {
      if (toolCtx.signal.aborted) {
        yield info('已被用户中断', 'error')
      } else {
        yield info(`API 请求失败：${(e as Error).message}`, 'error')
      }
      return
    }

    costTracker.addUsage(opts.model, result.usage)
    const assistantMessage: AssistantMessage = {
      kind: 'assistant',
      uuid: genId('asst'),
      model: opts.model,
      blocks: result.blocks,
      usage: result.usage,
      stopReason: result.stopReason,
    }
    messages.push(assistantMessage)
    yield { type: 'assistant_message', message: assistantMessage }

    const toolUses = result.blocks.filter((b): b is ToolUseBlock => b.type === 'tool_use')
    if (result.stopReason !== 'tool_use' && toolUses.length === 0) {
      if (result.stopReason === 'max_tokens') {
        yield info('回复因达到输出上限被截断，可输入"继续"让模型接着写', 'error')
      }
      return
    }
    if (toolUses.length === 0) return

    // —— 执行工具：整批全只读则并行，否则按序串行 ——
    const allReadOnly = toolUses.every(tu => {
      const tool = findTool(opts.tools, tu.name)
      return tool !== undefined && safeParses(tool, tu.input) && tool.isReadOnly(tu.input)
    })

    if (allReadOnly) {
      const startEvents: QueryEvent[] = []
      const pending = toolUses.map(tu => {
        const tool = findTool(opts.tools, tu.name)!
        startEvents.push({ type: 'tool_start', toolUseId: tu.id, display: tool.displayCall(tu.input) })
        return runTool(tu, opts)
      })
      for (const ev of startEvents) yield ev
      for (const p of pending) {
        const resultMsg = await p
        messages.push(resultMsg)
        yield { type: 'tool_result', message: resultMsg }
      }
    } else {
      let denied = false
      for (const tu of toolUses) {
        let resultMsg: ToolResultMessage
        if (toolCtx.signal.aborted || denied) {
          resultMsg = makeResult(tu, '操作未执行（会话被中断或用户拒绝了前序操作）', true)
        } else {
          const tool = findTool(opts.tools, tu.name)
          yield {
            type: 'tool_start',
            toolUseId: tu.id,
            display: tool && safeParses(tool, tu.input) ? tool.displayCall(tu.input) : `${tu.name}(…)`,
          }
          resultMsg = await runTool(tu, opts)
          if (resultMsg.resultForModel.startsWith(DENY_MARKER)) denied = true
        }
        messages.push(resultMsg)
        yield { type: 'tool_result', message: resultMsg }
      }
    }
  }
  yield info(`已达到最大轮数（${maxTurns}），停止`, 'error')
}

const DENY_MARKER = '用户拒绝了此次工具调用'

async function runTool(tu: ToolUseBlock, opts: QueryOptions): Promise<ToolResultMessage> {
  const tool = findTool(opts.tools, tu.name)
  if (!tool) {
    return makeResult(tu, `未知工具：${tu.name}。可用工具：${opts.tools.map(t => t.name).join(', ')}`, true)
  }
  const parsed = tool.schema.safeParse(tu.input)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')
    return makeResult(tu, `输入参数不合法：${issues}`, true)
  }
  const input = parsed.data

  const decision = checkPermission(tool, input, opts.toolCtx.permissionMode, opts.allowRules)
  if (decision === 'deny') {
    return makeResult(tu, `${DENY_MARKER}（权限不足）`, true)
  }
  if (decision === 'ask') {
    const answer = await opts.requestPermission({
      toolName: tool.name,
      display: tool.displayCall(input),
      input,
      suggestRule: ruleForAlways(tool, input),
    })
    if (answer === 'deny') {
      return makeResult(tu, `${DENY_MARKER}。请就此与用户沟通，或改用其他方式。`, true)
    }
    if (answer === 'always') {
      const rule = ruleForAlways(tool, input)
      opts.allowRules.push(rule)
      opts.onAllowAlways(rule)
    }
  }

  try {
    const out = await tool.call(input, opts.toolCtx)
    return {
      kind: 'tool_result',
      uuid: genId('result'),
      toolUseId: tu.id,
      toolName: tool.name,
      resultForModel: out.resultForModel,
      displayResult: out.displayResult ?? out.resultForModel,
      isError: out.isError ?? false,
    }
  } catch (e) {
    return makeResult(tu, `工具执行异常：${(e as Error).message}`, true)
  }
}

function makeResult(tu: ToolUseBlock, text: string, isError: boolean): ToolResultMessage {
  return {
    kind: 'tool_result',
    uuid: genId('result'),
    toolUseId: tu.id,
    toolName: tu.name,
    resultForModel: text,
    displayResult: text,
    isError,
  }
}

function safeParses(tool: AnyTool, input: unknown): boolean {
  return tool.schema.safeParse(input).success
}

function info(text: string, level: 'info' | 'error' = 'info'): QueryEvent {
  const message: InfoMessage = { kind: 'info', uuid: genId('info'), text, level }
  return { type: 'info', message }
}
