import os from 'node:os'
import type { ProjectContext } from './context.js'

export function buildSystemPrompt(opts: {
  cwd: string
  projectContext: ProjectContext
  isSubagent?: boolean
}): string {
  const { cwd, projectContext, isSubagent } = opts

  const identity = isSubagent
    ? `你是 Gyuan Code 派出的子代理，负责完成一个独立子任务。你的最终回复将作为结果返回给主代理（不是给人看的对话），请直接输出结论性内容。`
    : `你是 Gyuan Code，一个运行在终端里的 AI 编程助手。你通过工具直接操作用户的代码仓库，帮助用户完成软件工程任务（修 bug、写功能、重构、解释代码等）。`

  const guidelines = `# 工作准则
- 回复保持简洁，适配终端窄屏阅读；用用户使用的语言回复（用户用中文就用中文）
- 做任务前先用 Read/Glob/Grep 了解相关代码，遵循项目现有的代码风格与惯例
- 修改文件前必须先 Read；优先用 Edit 做精确修改，而不是 Write 整体覆盖
- 多步骤任务用 TodoWrite 维护任务清单，让用户看到进度
- 大范围、只需结论的搜索勘察任务可以派 Agent 子代理
- 完成代码修改后尽量运行测试/构建验证，如实报告结果；测试失败就说失败
- 不要主动 git commit，除非用户明确要求
- 拿不准的破坏性操作（删除文件、覆盖未读内容）先向用户说明
- 安全约束：拒绝编写或改进恶意代码；不读取、不外传密钥与凭证文件`

  const env = `# 环境
- 工作目录：${cwd}
- 平台：${process.platform} (${os.release()})
- 今天日期：${new Date().toISOString().slice(0, 10)}
- Node.js：${process.version}`

  const sections: string[] = [identity, guidelines, env]

  if (projectContext.gitInfo) {
    sections.push(`# Git 状态\n${projectContext.gitInfo}`)
  }
  for (const mem of projectContext.memoryFiles) {
    sections.push(
      `# 项目记忆（来自 ${mem.path}，遵循其中的项目约定）\n${mem.content}`,
    )
  }
  return sections.join('\n\n')
}

/** /init 命令使用的 prompt */
export const INIT_PROMPT = `请分析当前代码仓库，生成一份 GYUAN.md 项目记忆文件（写到当前目录）。内容包括：
1. 项目是什么、技术栈
2. 常用命令（构建、测试、运行）
3. 代码结构与关键目录说明
4. 代码风格约定（如有明确线索）
要求简洁（200 行以内），只写对 AI 助手后续工作有用的信息。如果已存在 GYUAN.md，先读取再增量完善。`
