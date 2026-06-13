import fs from 'node:fs'
import path from 'node:path'
import fg from 'fast-glob'
import { z } from 'zod'
import type { ToolDef } from './types.js'

const schema = z.object({
  pattern: z.string().describe('要搜索的正则表达式'),
  path: z.string().optional().describe('搜索起始目录（默认当前目录）'),
  include: z.string().optional().describe('文件过滤 glob，如 *.ts'),
})

type In = z.infer<typeof schema>

const MAX_MATCHES = 100
const MAX_FILE_SIZE = 1024 * 1024

export const grepTool: ToolDef<In> = {
  name: 'Grep',
  description: '在文件内容中按正则搜索，返回 文件:行号:内容。可用 include 过滤文件类型（如 *.ts）。',
  schema,
  isReadOnly: () => true,
  displayCall: input => `Grep(${input.pattern}${input.include ? `, ${input.include}` : ''})`,
  call: async (input, ctx) => {
    let re: RegExp
    try {
      re = new RegExp(input.pattern)
    } catch (e) {
      return { resultForModel: `无效的正则表达式：${(e as Error).message}`, isError: true }
    }
    const cwd = path.resolve(ctx.cwd, input.path ?? '.')
    const files = await fg(input.include ? `**/${input.include}` : '**/*', {
      cwd,
      ignore: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/*.lock', '**/package-lock.json'],
      onlyFiles: true,
      absolute: true,
      suppressErrors: true,
      dot: false,
    })
    const matches: string[] = []
    let scanned = 0
    for (const file of files) {
      if (matches.length >= MAX_MATCHES) break
      let stat: fs.Stats
      try {
        stat = fs.statSync(file)
      } catch {
        continue
      }
      if (stat.size > MAX_FILE_SIZE) continue
      const raw = fs.readFileSync(file)
      if (raw.subarray(0, 4096).includes(0)) continue // 跳过二进制
      scanned += 1
      const lines = raw.toString('utf8').split('\n')
      for (let i = 0; i < lines.length && matches.length < MAX_MATCHES; i++) {
        if (re.test(lines[i])) {
          const text = lines[i].length > 250 ? lines[i].slice(0, 250) + '…' : lines[i]
          matches.push(`${path.relative(ctx.cwd, file)}:${i + 1}:${text}`)
        }
      }
    }
    const body = matches.join('\n') || '未找到匹配'
    const more = matches.length >= MAX_MATCHES ? `\n... [达到 ${MAX_MATCHES} 条上限，建议收窄 pattern 或 include]` : ''
    return { resultForModel: body + more, displayResult: `${matches.length} 处匹配（扫描 ${scanned} 个文件）` }
  },
}
