import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { ToolDef } from './types.js'

const schema = z.object({
  file_path: z.string().describe('文件的绝对路径'),
  content: z.string().describe('完整的文件内容'),
})

type In = z.infer<typeof schema>

export const writeTool: ToolDef<In> = {
  name: 'Write',
  description:
    '写入文件（整文件覆盖）。覆盖已存在的文件前必须先 Read 过该文件；局部修改请优先用 Edit。',
  schema,
  isReadOnly: () => false,
  isEdit: true,
  displayCall: input => `Write(${input.file_path})`,
  call: async (input, ctx) => {
    const file = path.resolve(ctx.cwd, input.file_path)
    const exists = fs.existsSync(file)
    if (exists) {
      const readMtime = ctx.readFileState.get(file)
      if (readMtime === undefined) {
        return { resultForModel: `${file} 已存在但尚未读取。请先用 Read 工具读取后再覆盖。`, isError: true }
      }
      if (fs.statSync(file).mtimeMs > readMtime) {
        return { resultForModel: `${file} 在读取之后被外部修改过，请重新 Read 后再写入。`, isError: true }
      }
    }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, input.content)
    ctx.readFileState.set(file, fs.statSync(file).mtimeMs)
    const lines = input.content.split('\n').length
    return {
      resultForModel: `已写入 ${file}（${lines} 行）`,
      displayResult: `${exists ? '覆盖' : '新建'} ${displayPath(ctx.cwd, file)}（${lines} 行）`,
    }
  },
}

function displayPath(cwd: string, file: string): string {
  const rel = path.relative(cwd, file)
  return rel && !rel.startsWith('..') ? rel : file
}
