import path from 'node:path'
import fg from 'fast-glob'
import { z } from 'zod'
import type { ToolDef } from './types.js'

const schema = z.object({
  pattern: z.string().describe('glob 模式，如 **/*.ts'),
  path: z.string().optional().describe('搜索起始目录（默认当前目录）'),
})

type In = z.infer<typeof schema>

const MAX_RESULTS = 200

export const globTool: ToolDef<In> = {
  name: 'Glob',
  description: '按 glob 模式查找文件（如 **/*.ts、src/**/*.test.js），自动忽略 node_modules 与 .git。',
  schema,
  isReadOnly: () => true,
  displayCall: input => `Glob(${input.pattern}${input.path ? `, ${input.path}` : ''})`,
  call: async (input, ctx) => {
    const cwd = path.resolve(ctx.cwd, input.path ?? '.')
    const files = await fg(input.pattern, {
      cwd,
      ignore: ['**/node_modules/**', '**/.git/**'],
      dot: false,
      onlyFiles: true,
      absolute: true,
      suppressErrors: true,
    })
    files.sort()
    const shown = files.slice(0, MAX_RESULTS)
    const body = shown.join('\n') || '未找到匹配的文件'
    const more = files.length > MAX_RESULTS ? `\n... [共 ${files.length} 个，仅显示前 ${MAX_RESULTS} 个]` : ''
    return { resultForModel: body + more, displayResult: `${files.length} 个文件` }
  },
}
