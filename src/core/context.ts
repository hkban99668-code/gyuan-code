import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const MEMORY_FILENAMES = ['GYUAN.md', 'AGENTS.md', 'CLAUDE.md']
const MAX_MEMORY_CHARS = 20_000

export type ProjectContext = {
  memoryFiles: Array<{ path: string; content: string }>
  gitInfo: string | null
}

/** 从 cwd 向上递归查找项目记忆文件（每层取优先级最高的一个），外加 ~/.gyuan/GYUAN.md 全局记忆 */
export function loadProjectContext(cwd: string): ProjectContext {
  const memoryFiles: Array<{ path: string; content: string }> = []

  const globalMemory = path.join(os.homedir(), '.gyuan', 'GYUAN.md')
  if (fs.existsSync(globalMemory)) {
    memoryFiles.push(readMemory(globalMemory))
  }

  const chain: string[] = []
  let dir = path.resolve(cwd)
  while (true) {
    chain.unshift(dir) // 根目录在前，越近 cwd 越后（越靠近越优先生效）
    const parent = path.dirname(dir)
    if (parent === dir || dir === os.homedir()) break
    dir = parent
  }
  for (const d of chain) {
    for (const name of MEMORY_FILENAMES) {
      const file = path.join(d, name)
      if (fs.existsSync(file)) {
        memoryFiles.push(readMemory(file))
        break
      }
    }
  }

  return { memoryFiles, gitInfo: getGitInfo(cwd) }
}

function readMemory(file: string): { path: string; content: string } {
  let content = ''
  try {
    content = fs.readFileSync(file, 'utf8')
  } catch {
    // 读取失败按空内容处理
  }
  if (content.length > MAX_MEMORY_CHARS) content = content.slice(0, MAX_MEMORY_CHARS) + '\n... [截断]'
  return { path: file, content }
}

function getGitInfo(cwd: string): string | null {
  const git = (...args: string[]): string => {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return ''
    }
  }
  if (git('rev-parse', '--is-inside-work-tree') !== 'true') return null
  const branch = git('branch', '--show-current') || '(detached)'
  const status = git('status', '--porcelain').split('\n').slice(0, 20).join('\n')
  const log = git('log', '--oneline', '-5')
  return [
    `当前分支：${branch}`,
    status ? `工作区状态（前 20 条）：\n${status}` : '工作区干净',
    log ? `最近提交：\n${log}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}
