import fs from 'node:fs'
import path from 'node:path'
import { GYUAN_DIR } from '../config/config.js'

const HISTORY_PATH = path.join(GYUAN_DIR, 'history.jsonl')
const MAX_LOAD = 100

export function loadHistory(): string[] {
  try {
    const lines = fs.readFileSync(HISTORY_PATH, 'utf8').trim().split('\n')
    const inputs: string[] = []
    for (const line of lines.slice(-MAX_LOAD)) {
      try {
        const e = JSON.parse(line)
        if (typeof e.input === 'string' && e.input.trim()) inputs.push(e.input)
      } catch {
        // 跳过损坏行
      }
    }
    return inputs
  } catch {
    return []
  }
}

export function appendHistory(input: string, cwd: string): void {
  try {
    fs.mkdirSync(GYUAN_DIR, { recursive: true })
    fs.appendFileSync(HISTORY_PATH, JSON.stringify({ ts: Date.now(), cwd, input }) + '\n')
  } catch {
    // 历史写入失败不影响主流程
  }
}
