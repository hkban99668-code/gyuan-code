import type { AnyTool, PermissionMode } from '../tools/types.js'

export type PermissionDecision = 'allow' | 'ask' | 'deny'

/**
 * 规则格式：
 *   "Read"           —— 放行整个工具
 *   "Bash(git *)"    —— 放行 Bash 中以 "git " 开头的命令（前缀匹配，* 通配尾部）
 */
export function matchesRule(rule: string, toolName: string, input: unknown): boolean {
  const m = rule.match(/^([A-Za-z]+)\((.*)\)$/)
  if (!m) return rule === toolName
  if (m[1] !== toolName) return false
  if (toolName === 'Bash') {
    const cmd = String((input as { command?: string })?.command ?? '').trim()
    const pattern = m[2].trim()
    if (pattern === '*') return true
    if (pattern.endsWith('*')) return cmd.startsWith(pattern.slice(0, -1).trimEnd() + ' ') || cmd === pattern.slice(0, -1).trim()
    return cmd === pattern
  }
  return false
}

export function checkPermission(
  tool: AnyTool,
  input: unknown,
  mode: PermissionMode,
  allowRules: string[],
): PermissionDecision {
  if (tool.isReadOnly(input)) return 'allow'
  if (mode === 'bypass') return 'allow'
  if (mode === 'acceptEdits' && tool.isEdit) return 'allow'
  for (const rule of allowRules) {
    if (matchesRule(rule, tool.name, input)) return 'allow'
  }
  return 'ask'
}

/** "不再询问"时建议持久化的规则 */
export function ruleForAlways(tool: AnyTool, input: unknown): string {
  return tool.ruleForAlways ? tool.ruleForAlways(input) : tool.name
}
