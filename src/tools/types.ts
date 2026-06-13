import type { z } from 'zod'
import type { TodoItem } from '../types.js'
import type { PersistentShell } from './shell.js'

export type ToolOutput = {
  /** 回灌给模型的 tool_result 文本 */
  resultForModel: string
  /** 终端展示文本；缺省取 resultForModel */
  displayResult?: string
  isError?: boolean
}

export type PermissionMode = 'default' | 'acceptEdits' | 'bypass'

export type ToolContext = {
  cwd: string
  /** path -> 最近一次 Read 时文件的 mtimeMs。Edit/Write 据此强制"先读后写"。 */
  readFileState: Map<string, number>
  todos: TodoItem[]
  shell: PersistentShell
  permissionMode: PermissionMode
  signal: AbortSignal
  /** 由 session 装配时注入，AgentTool 用它跑子代理 */
  runSubagent?: (prompt: string) => Promise<string>
}

// 工具实现内部用具体 In 类型，注册表层用 unknown 擦除，调用前必经 schema.parse
export interface ToolDef<In = unknown> {
  name: string
  description: string
  schema: z.ZodType<In>
  /** 只读工具跳过权限询问，且同一批次可并行执行 */
  isReadOnly: (input: In) => boolean
  /** 是否属于"编辑类"（acceptEdits 模式直接放行） */
  isEdit?: boolean
  /** 终端上对一次调用的单行描述，如 Bash(ls -la) */
  displayCall: (input: In) => string
  /** "不再询问"时持久化的规则，如 Bash(git *)；缺省为工具名 */
  ruleForAlways?: (input: In) => string
  call: (input: In, ctx: ToolContext) => Promise<ToolOutput>
}

export type AnyTool = ToolDef<any>
