import type { AnyTool } from './types.js'
import { bashTool } from './bash.js'
import { readTool } from './read.js'
import { writeTool } from './write.js'
import { editTool } from './edit.js'
import { globTool } from './glob.js'
import { grepTool } from './grep.js'
import { todoTool } from './todo.js'
import { agentTool } from './agent.js'

export const allTools: AnyTool[] = [
  bashTool,
  readTool,
  writeTool,
  editTool,
  globTool,
  grepTool,
  todoTool,
  agentTool,
]

/** 子代理可用的工具：去掉 Agent（防递归）与 TodoWrite（属于主会话状态） */
export const subagentTools: AnyTool[] = allTools.filter(
  t => t.name !== 'Agent' && t.name !== 'TodoWrite',
)

export function findTool(tools: AnyTool[], name: string): AnyTool | undefined {
  return tools.find(t => t.name === name)
}
