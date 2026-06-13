import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { GMessage } from '../types.js'
import { GYUAN_DIR } from '../config/config.js'

const SESSIONS_DIR = path.join(GYUAN_DIR, 'sessions')

function fileFor(cwd: string): string {
  const hash = crypto.createHash('sha1').update(path.resolve(cwd)).digest('hex').slice(0, 16)
  return path.join(SESSIONS_DIR, `${hash}.json`)
}

/** 每轮结束后保存当前目录的会话，供 --continue 续接 */
export function saveTranscript(cwd: string, messages: GMessage[]): void {
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true })
    fs.writeFileSync(fileFor(cwd), JSON.stringify({ cwd: path.resolve(cwd), ts: Date.now(), messages }))
  } catch {
    // 持久化失败不影响主流程
  }
}

export function loadTranscript(cwd: string): GMessage[] | null {
  try {
    const data = JSON.parse(fs.readFileSync(fileFor(cwd), 'utf8'))
    if (Array.isArray(data.messages) && data.messages.length > 0) return data.messages
  } catch {
    // 没有可续接的会话
  }
  return null
}
