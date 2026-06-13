# Gyuan Code 设计文档

> 2026-06-12 · 基于对 claude-code-origin 源码（~1900 文件）的架构勘察，从零实现的原创精简版。
> 学习其**设计思想**，不复制其代码。

## 1. 目标与范围

一个真正可运行的终端 AI 编程助手：

- 交互式 REPL（流式输出、markdown 渲染、工具调用可视化）
- Agent 主循环：LLM ↔ 工具执行闭环
- 8 个核心工具：Bash / Read / Write / Edit / Glob / Grep / TodoWrite / Agent(子代理)
- 三态权限系统（allow/ask/deny + 规则持久化 + 权限模式）
- Slash 命令：/help /clear /model /cost /compact /tools /init /exit
- 项目记忆（GYUAN.md）+ git 上下文注入 system prompt
- 上下文压缩（/compact + 自动压缩）
- 非交互 print 模式（`gyuan -p "..."`）
- 多 Provider：Anthropic / OpenAI 兼容端点 / mock（离线确定性测试）
- 成本统计、输入历史、会话续接（--continue）

**明确不做**（YAGNI）：MCP、插件、hooks、vim 模式、语音、远程任务、后台 shell 任务。

## 2. 与 origin 的设计对应

| origin 概念 | Gyuan Code 实现 | 取舍说明 |
|---|---|---|
| `query.ts` async generator 主循环 | `core/query.ts`，同样是 async generator yield 事件 | 保留核心模式，去掉 7 个恢复分支，保留 compact 一种 |
| `Tool.ts` 接口（zod schema、isReadOnly、checkPermissions） | `tools/types.ts` 的 `ToolDef` | 字段精简到 7 个 |
| 三态权限 + permission mode + always-allow 持久化 | `permissions/permissions.ts` | 模式留 default/acceptEdits/bypass 三种 |
| BashTool 持久 shell + sentinel | `tools/shell.ts` PersistentShell | 同样 sentinel 方案，去掉后台任务 |
| readFileState 强制 Read→Edit | `ToolContext.readFileState`（mtime 校验） | 完整保留，这是防误写的关键设计 |
| React+Ink REPL、Static 已完成消息 | `ui/App.tsx` + ink 5 | 用官方 ink，不自建渲染引擎 |
| Command 三型（local/prompt/local-jsx） | local / prompt 两型 | local-jsx 场景并入 local |
| normalizeMessagesForAPI | `core/messages.ts` toApiMessages | tool_result 归并进 user message |
| autoCompact 阈值触发 | `core/compact.ts`，0.8×上下文窗口触发 | 单层压缩，无 microcompact |
| AgentTool 子代理隔离上下文 | `tools/agent.ts` + `ToolContext.runSubagent` | 同步执行，非交互权限（ask→deny） |
| cost-tracker 定价表 | `session/costTracker.ts` | 含 cache 读写折算 |

## 3. 模块结构

```
src/
├── cli.tsx              入口：commander 解析 → REPL 或 print 模式
├── types.ts             Message/ContentBlock/Usage 等核心类型
├── core/
│   ├── query.ts         Agent 主循环（async generator）
│   ├── messages.ts      消息构造与 API 格式转换
│   ├── systemPrompt.ts  system prompt 组装
│   ├── context.ts       GYUAN.md 发现 + git 状态
│   └── compact.ts       上下文压缩
├── providers/           统一流式接口
│   ├── types.ts         Provider 接口 + ToolSpec
│   ├── anthropic.ts     @anthropic-ai/sdk
│   ├── openai.ts        OpenAI 兼容（原生 fetch + SSE）
│   └── mock.ts          确定性脚本化 provider（测试/演示）
├── tools/
│   ├── types.ts         ToolDef / ToolContext / ToolOutput
│   ├── shell.ts         持久 shell（sentinel 协议）
│   ├── bash.ts read.ts write.ts edit.ts glob.ts grep.ts todo.ts agent.ts
│   └── index.ts         注册表
├── permissions/permissions.ts   三态判定 + 规则匹配（Bash 前缀规则）
├── config/config.ts     ~/.gyuan/config.json + 项目 .gyuan/settings.json + 定价表
├── session/
│   ├── session.ts       装配工厂（config+provider+tools+ctx 接线）
│   ├── costTracker.ts   token/费用累计
│   ├── history.ts       输入历史持久化
│   └── transcript.ts    会话保存/续接（--continue）
├── commands/index.ts    slash 命令（local/prompt 两型）
└── ui/
    ├── App.tsx          REPL 根组件
    ├── markdown.ts      marked lexer → ANSI
    └── components/      TextInput/Select/Spinner/MessageView/PermissionPrompt/TodoPanel
```

## 4. 关键数据流

```
用户输入 → App.handleSubmit
  ├─ "/xxx" → commands 分发（local 直接执行 / prompt 转用户消息）
  └─ 普通文本 → query() 主循环：
       while turns < max:
         autoCompact 检查 → provider.stream(messages, tools)
           ├─ onEvent(text_delta) → yield → UI 增量渲染
           └─ 返回 blocks + usage + stopReason
         yield assistant_message（costTracker 记账）
         stopReason ≠ tool_use → break
         for tool_use block:
           zod 校验 → 权限判定(allow/ask/deny)
             ask → yield 权限请求 → UI 对话框 → allow/always/deny
           执行（全只读批次并行，否则串行）→ yield tool_result
         tool_results 作为 user message 回灌 → continue
```

## 5. 权限模型

- 规则格式：`ToolName` 或 `Bash(prefix *)`（如 `Bash(git *)`）
- 判定顺序：只读工具 → allow；bypass 模式 → allow；acceptEdits 模式且为编辑类 → allow；规则匹配 → allow；否则 ask
- ask 在 REPL 弹对话框（Yes / Yes&不再询问 / No）；"不再询问"写入项目 `.gyuan/settings.json`
- print 模式 / 子代理：ask 自动 deny（除非 --yolo）

## 6. 验证策略

- mock provider 读 `GYUAN_MOCK_SCRIPT` 指定的 JSON 脚本，逐轮回放（可含 tool_use）→ 端到端验证主循环、工具落盘、权限拒绝路径，全程离线
- e2e 测试：print 模式跑 mock 脚本，断言文件产物与 stdout
- tmux 实测交互 REPL
- 真实 API：设 `ANTHROPIC_API_KEY`（或 OpenAI 兼容 `GYUAN_BASE_URL`+`GYUAN_API_KEY`）即可
