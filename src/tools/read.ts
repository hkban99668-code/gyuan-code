import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { ToolDef } from './types.js'

const MAX_LINES = 2000
const MAX_LINE_LEN = 2000

const schema = z.object({
  file_path: z.string().describe('文件的绝对路径'),
  offset: z.number().optional().describe('起始行号（1 起）'),
  limit: z.number().optional().describe('最多读取的行数'),
})

type In = z.infer<typeof schema>

export const readTool: ToolDef<In> = {
  name: 'Read',
  description:
    '读取文本文件，返回带行号的内容（类似 cat -n）。默认最多 2000 行；大文件可用 offset/limit 分段读取。修改文件前必须先用本工具读取。',
  schema,
  isReadOnly: () => true,
  displayCall: input => `Read(${input.file_path})`,
  call: async (input, ctx) => {
    const file = path.resolve(ctx.cwd, input.file_path)
    let stat: fs.Stats
    try {
      stat = fs.statSync(file)
    } catch {
      return { resultForModel: `文件不存在：${file}`, isError: true }
    }
    if (stat.isDirectory()) {
      return { resultForModel: `${file} 是目录，请用 Glob 或 Bash(ls) 查看`, isError: true }
    }
    if (stat.size > 10 * 1024 * 1024) {
      return { resultForModel: `文件过大（${Math.round(stat.size / 1024 / 1024)}MB），请用 offset/limit 或 Grep`, isError: true }
    }
    const raw = fs.readFileSync(file)
    if (raw.includes(0)) {
      return { resultForModel: `${file} 是二进制文件，无法以文本读取`, isError: true }
    }
    const allLines = raw.toString('utf8').split('\n')
    const offset = Math.max(1, input.offset ?? 1)
    const limit = Math.min(input.limit ?? MAX_LINES, MAX_LINES)
    const slice = allLines.slice(offset - 1, offset - 1 + limit)
    const numbered = slice
      .map((l, i) => {
        const line = l.length > MAX_LINE_LEN ? l.slice(0, MAX_LINE_LEN) + '…[截断]' : l
        return `${String(offset + i).padStart(6)}\t${line}`
      })
      .join('\n')
    ctx.readFileState.set(file, stat.mtimeMs)
    const more =
      offset - 1 + limit < allLines.length
        ? `\n... [共 ${allLines.length} 行，可用 offset=${offset + limit} 继续读取]`
        : ''
    return {
      resultForModel: (numbered || '(空文件)') + more,
      displayResult: `读取 ${slice.length} 行`,
    }
  },
}
