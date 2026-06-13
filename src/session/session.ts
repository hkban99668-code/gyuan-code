import type { GMessage, TodoItem } from '../types.js'
import { genId } from '../types.js'
import { loadConfig, resolveApiKey, saveAllowRule, type GyuanConfig, type ProviderName } from '../config/config.js'
import type { Provider } from '../providers/types.js'
import { createAnthropicProvider } from '../providers/anthropic.js'
import { createOpenAIProvider } from '../providers/openai.js'
import { createMockProvider } from '../providers/mock.js'
import { allTools, subagentTools } from '../tools/index.js'
import type { PermissionMode, ToolContext } from '../tools/types.js'
import { PersistentShell } from '../tools/shell.js'
import { loadProjectContext } from '../core/context.js'
import { buildSystemPrompt } from '../core/systemPrompt.js'
import { query, type PermissionRequester, type QueryEvent } from '../core/query.js'
import { compactConversation } from '../core/compact.js'
import { CostTracker } from './costTracker.js'
import { saveTranscript, loadTranscript } from './transcript.js'

export type SessionOptions = {
  cwd: string
  permissionMode: PermissionMode
  model?: string
  provider?: ProviderName
  baseUrl?: string
  apiKey?: string
  maxTurns?: number
  continueLast?: boolean
}

export type Session = {
  cwd: string
  config: GyuanConfig
  providerName: string
  model: string
  permissionMode: PermissionMode
  messages: GMessage[]
  todos: TodoItem[]
  costTracker: CostTracker
  /** 启动时需要展示给用户的提示（如 mock 降级原因） */
  notice?: string
  runQuery(requestPermission: PermissionRequester, signal: AbortSignal): AsyncGenerator<QueryEvent>
  compact(signal: AbortSignal): Promise<number>
  saveAllow(rule: string): void
  save(): void
  dispose(): void
}

export function createSession(opts: SessionOptions): Session {
  const config = loadConfig(opts.cwd)
  if (opts.model) config.model = opts.model
  if (opts.provider) config.provider = opts.provider
  if (opts.baseUrl) config.baseUrl = opts.baseUrl
  if (opts.apiKey) config.apiKey = opts.apiKey

  let notice: string | undefined
  let provider: Provider
  const apiKey = resolveApiKey(config)
  if (config.provider === 'mock') {
    provider = createMockProvider()
  } else if (!apiKey) {
    provider = createMockProvider()
    config.model = 'mock'
    notice =
      '未检测到 API key，已进入 mock 演示模式。设置 ANTHROPIC_API_KEY（或 GYUAN_BASE_URL + GYUAN_API_KEY 指向 OpenAI 兼容端点）后重启即可接入真实模型。'
  } else if (config.provider === 'openai') {
    provider = createOpenAIProvider({ apiKey, baseUrl: config.baseUrl })
  } else {
    provider = createAnthropicProvider({ apiKey, baseUrl: config.baseUrl })
  }

  const projectContext = loadProjectContext(opts.cwd)
  const system = buildSystemPrompt({ cwd: opts.cwd, projectContext })
  const subagentSystem = buildSystemPrompt({ cwd: opts.cwd, projectContext, isSubagent: true })

  const costTracker = new CostTracker()
  const shell = new PersistentShell(opts.cwd)
  const readFileState = new Map<string, number>()
  const todos: TodoItem[] = []
  const allowRules = [...config.permissions.allow]
  const messages: GMessage[] = (opts.continueLast ? loadTranscript(opts.cwd) : null) ?? []
  if (opts.continueLast && messages.length > 0) {
    notice = `已续接上次会话（${messages.length} 条消息）`
  }

  const runSubagent = async (prompt: string, signal: AbortSignal): Promise<string> => {
    const subShell = new PersistentShell(opts.cwd)
    const subCtx: ToolContext = {
      cwd: opts.cwd,
      readFileState: new Map(),
      todos: [],
      shell: subShell,
      permissionMode: opts.permissionMode,
      signal,
    }
    const subMessages: GMessage[] = [{ kind: 'user', uuid: genId('user'), text: prompt }]
    try {
      const gen = query({
        messages: subMessages,
        provider,
        model: config.model,
        system: subagentSystem,
        maxTokens: config.maxTokens,
        contextWindow: config.contextWindow,
        tools: subagentTools,
        toolCtx: subCtx,
        allowRules,
        onAllowAlways: () => {},
        requestPermission: async () => 'deny', // 子代理非交互：ask 即 deny
        costTracker,
        maxTurns: 20,
      })
      for await (const _ of gen) {
        // 子代理事件不上屏，只取最终结论
      }
      const lastAssistant = [...subMessages].reverse().find(m => m.kind === 'assistant')
      if (!lastAssistant || lastAssistant.kind !== 'assistant') return '(子代理无输出)'
      return lastAssistant.blocks
        .filter(b => b.type === 'text')
        .map(b => (b.type === 'text' ? b.text : ''))
        .join('\n')
    } finally {
      subShell.dispose()
    }
  }

  const session: Session = {
    cwd: opts.cwd,
    config,
    providerName: provider.name,
    model: config.model,
    permissionMode: opts.permissionMode,
    messages,
    todos,
    costTracker,
    notice,

    async *runQuery(requestPermission, signal) {
      const toolCtx: ToolContext = {
        cwd: opts.cwd,
        readFileState,
        todos,
        shell,
        permissionMode: opts.permissionMode,
        signal,
        runSubagent: prompt => runSubagent(prompt, signal),
      }
      yield* query({
        messages,
        provider,
        model: session.model,
        system,
        maxTokens: config.maxTokens,
        contextWindow: config.contextWindow,
        tools: allTools,
        toolCtx,
        allowRules,
        onAllowAlways: rule => saveAllowRule(opts.cwd, rule),
        requestPermission,
        costTracker,
        maxTurns: opts.maxTurns,
      })
    },

    async compact(signal) {
      const before = messages.length
      const { newMessages, usage } = await compactConversation({
        messages,
        provider,
        model: session.model,
        maxTokens: config.maxTokens,
        signal,
      })
      costTracker.addUsage(session.model, usage)
      costTracker.lastContextTokens = 0
      messages.splice(0, messages.length, ...newMessages)
      return before
    },

    saveAllow(rule) {
      saveAllowRule(opts.cwd, rule)
    },

    save() {
      saveTranscript(opts.cwd, messages)
    },

    dispose() {
      shell.dispose()
    },
  }
  return session
}
