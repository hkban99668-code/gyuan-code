import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export type ProviderName = 'anthropic' | 'openai' | 'mock'

export type GyuanConfig = {
  provider: ProviderName
  model: string
  /** 压缩/子代理等辅助任务用的小模型；缺省与 model 相同 */
  smallModel?: string
  baseUrl?: string
  apiKey?: string
  maxTokens: number
  contextWindow: number
  permissions: { allow: string[] }
}

export const GYUAN_DIR = path.join(os.homedir(), '.gyuan')
const GLOBAL_CONFIG_PATH = path.join(GYUAN_DIR, 'config.json')
const PROJECT_SETTINGS_REL = path.join('.gyuan', 'settings.json')

const DEFAULTS: GyuanConfig = {
  provider: 'anthropic',
  model: 'claude-sonnet-4-6',
  maxTokens: 8192,
  contextWindow: 200_000,
  permissions: { allow: [] },
}

function readJson(file: string): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

export function loadConfig(cwd: string): GyuanConfig {
  const global = readJson(GLOBAL_CONFIG_PATH)
  const project = readJson(path.join(cwd, PROJECT_SETTINGS_REL))
  const merged: GyuanConfig = {
    ...DEFAULTS,
    ...global,
    ...project,
    permissions: {
      allow: [
        ...((global.permissions as { allow?: string[] } | undefined)?.allow ?? []),
        ...((project.permissions as { allow?: string[] } | undefined)?.allow ?? []),
      ],
    },
  }
  // 环境变量优先级最高
  if (process.env.GYUAN_PROVIDER) merged.provider = process.env.GYUAN_PROVIDER as ProviderName
  if (process.env.GYUAN_MODEL) merged.model = process.env.GYUAN_MODEL
  if (process.env.GYUAN_BASE_URL) merged.baseUrl = process.env.GYUAN_BASE_URL
  return merged
}

export function resolveApiKey(config: GyuanConfig): string | undefined {
  return (
    process.env.GYUAN_API_KEY ??
    (config.provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY) ??
    config.apiKey
  )
}

export function saveGlobalConfig(patch: Partial<GyuanConfig>): void {
  fs.mkdirSync(GYUAN_DIR, { recursive: true })
  const current = readJson(GLOBAL_CONFIG_PATH)
  fs.writeFileSync(GLOBAL_CONFIG_PATH, JSON.stringify({ ...current, ...patch }, null, 2) + '\n')
}

/** "不再询问" 的权限规则写入项目级 settings */
export function saveAllowRule(cwd: string, rule: string): void {
  const file = path.join(cwd, PROJECT_SETTINGS_REL)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const current = readJson(file)
  const perms = (current.permissions as { allow?: string[] } | undefined) ?? {}
  const allow = new Set(perms.allow ?? [])
  allow.add(rule)
  fs.writeFileSync(
    file,
    JSON.stringify({ ...current, permissions: { ...perms, allow: [...allow] } }, null, 2) + '\n',
  )
}

/** 每百万 token 美元价：[input, output]。cache 写 1.25x input、读 0.1x input。 */
const MODEL_PRICES: Array<[RegExp, [number, number]]> = [
  [/claude-opus-4/, [5, 25]],
  [/claude-sonnet-4/, [3, 15]],
  [/claude-haiku-4/, [1, 5]],
  [/claude-3-5-haiku/, [0.8, 4]],
  [/deepseek/, [0.27, 1.1]],
  [/mock/, [0, 0]],
]

export function priceFor(model: string): [number, number] {
  for (const [re, p] of MODEL_PRICES) if (re.test(model)) return p
  return [3, 15]
}
