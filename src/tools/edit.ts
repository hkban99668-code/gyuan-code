import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { ToolDef } from './types.js'

const schema = z.object({
  file_path: z.string().describe('文件的绝对路径'),
  old_string: z.string().describe('要被替换的原文（必须与文件内容精确一致且唯一）'),
  new_string: z.string().describe('替换后的内容'),
  replace_all: z.boolean().optional().describe('替换所有匹配（默认 false，要求唯一匹配）'),
})

type In = z.infer<typeof schema>

export const editTool: ToolDef<In> = {
  name: 'Edit',
  description:
    '对文件做精确字符串替换。old_string 必须与文件内容完全一致（含缩进），且在文件中唯一，否则失败；可用 replace_all 替换全部。编辑前必须先用 Read 读取该文件。',
  schema,
  isReadOnly: () => false,
  isEdit: true,
  displayCall: input => `Edit(${input.file_path})`,
  call: async (input, ctx) => {
    const file = path.resolve(ctx.cwd, input.file_path)
    if (!fs.existsSync(file)) {
      return { resultForModel: `文件不存在：${file}`, isError: true }
    }
    const readMtime = ctx.readFileState.get(file)
    if (readMtime === undefined) {
      return { resultForModel: `编辑前必须先用 Read 工具读取 ${file}`, isError: true }
    }
    if (fs.statSync(file).mtimeMs > readMtime) {
      return { resultForModel: `${file} 在读取之后被外部修改过，请重新 Read 后再编辑。`, isError: true }
    }
    if (input.old_string === input.new_string) {
      return { resultForModel: 'old_string 与 new_string 相同，无需修改', isError: true }
    }
    const content = fs.readFileSync(file, 'utf8')
    const count = content.split(input.old_string).length - 1
    if (count === 0) {
      return { resultForModel: `未找到 old_string。请 Read 确认内容后重试（注意缩进与空白需完全一致）。`, isError: true }
    }
    if (count > 1 && !input.replace_all) {
      return {
        resultForModel: `old_string 出现 ${count} 次，无法确定替换目标。请扩大 old_string 上下文使其唯一，或使用 replace_all。`,
        isError: true,
      }
    }
    const next = input.replace_all
      ? content.split(input.old_string).join(input.new_string)
      : content.replace(input.old_string, input.new_string)
    fs.writeFileSync(file, next)
    ctx.readFileState.set(file, fs.statSync(file).mtimeMs)
    const replaced = input.replace_all ? count : 1
    return {
      resultForModel: `已替换 ${replaced} 处`,
      displayResult: `${displayPath(ctx.cwd, file)} 替换 ${replaced} 处（-${input.old_string.split('\n').length}/+${input.new_string.split('\n').length} 行）`,
    }
  },
}

function displayPath(cwd: string, file: string): string {
  const rel = path.relative(cwd, file)
  return rel && !rel.startsWith('..') ? rel : file
}
