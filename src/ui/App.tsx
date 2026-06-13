import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Static, Text, useApp, useInput } from 'ink'
import type { Session } from '../session/session.js'
import type { PermissionRequest, PermissionRequester } from '../core/query.js'
import { createUserMessage } from '../core/messages.js'
import { genId, type TodoItem } from '../types.js'
import { commands, findCommand, type CommandContext } from '../commands/index.js'
import { loadHistory, appendHistory } from '../session/history.js'
import { renderMarkdown } from './markdown.js'
import { MessageView, type DisplayItem } from './components/MessageView.js'
import { TextInput } from './components/TextInput.js'
import { Spinner } from './components/Spinner.js'
import { PermissionPrompt } from './components/PermissionPrompt.js'
import { TodoPanel } from './components/TodoPanel.js'
import { VERSION } from '../version.js'

type PermState = {
  request: PermissionRequest
  resolve: (answer: 'allow' | 'always' | 'deny') => void
}

/** Omit 在可辨识联合上需要分配展开，否则会塌缩成公共字段 */
type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never

export function App(props: { session: Session; initialPrompt?: string }) {
  const { session } = props
  const { exit } = useApp()

  const [staticItems, setStaticItems] = useState<DisplayItem[]>(() => [banner(session)])
  const [streamText, setStreamText] = useState('')
  const [runningTools, setRunningTools] = useState<string[]>([])
  const [isWorking, setIsWorking] = useState(false)
  const [perm, setPerm] = useState<PermState | null>(null)
  const [todos, setTodos] = useState<TodoItem[]>([])
  const [input, setInput] = useState('')
  const [cursor, setCursor] = useState(0)
  const [exitHint, setExitHint] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const runningRef = useRef(new Map<string, string>())
  const historyRef = useRef<string[]>(loadHistory())
  const histIdxRef = useRef<number | null>(null)
  const draftRef = useRef('')
  /** 任务执行中提交的输入排队，结束后自动执行 */
  const queueRef = useRef<string[]>([])
  const handleSubmitRef = useRef<(text: string) => void>(() => {})

  const pushItem = useCallback((item: DistributiveOmit<DisplayItem, 'id'>) => {
    setStaticItems(prev => [...prev, { ...item, id: genId('item') } as DisplayItem])
  }, [])

  const addInfo = useCallback(
    (text: string, level: 'info' | 'error' = 'info') => pushItem({ type: 'info', text, level }),
    [pushItem],
  )

  const doExit = useCallback(() => {
    session.save()
    session.dispose()
    exit()
  }, [session, exit])

  const requestPermission: PermissionRequester = useCallback(
    request =>
      new Promise(resolve => {
        setPerm({
          request,
          resolve: answer => {
            setPerm(null)
            resolve(answer)
          },
        })
      }),
    [],
  )

  const runQuery = useCallback(
    async (prompt: string, display?: string, skipEcho = false) => {
      session.messages.push(createUserMessage(prompt, display))
      if (!skipEcho) pushItem({ type: 'user', text: display ?? prompt })
      setIsWorking(true)
      const ac = new AbortController()
      abortRef.current = ac
      try {
        for await (const ev of session.runQuery(requestPermission, ac.signal)) {
          switch (ev.type) {
            case 'assistant_delta':
              setStreamText(t => t + ev.text)
              break
            case 'assistant_message': {
              setStreamText('')
              const text = ev.message.blocks
                .filter(b => b.type === 'text')
                .map(b => (b.type === 'text' ? b.text : ''))
                .join('')
              if (text.trim()) pushItem({ type: 'assistant', text })
              break
            }
            case 'tool_start':
              runningRef.current.set(ev.toolUseId, ev.display)
              setRunningTools([...runningRef.current.values()])
              break
            case 'tool_result': {
              const display = runningRef.current.get(ev.message.toolUseId) ?? ev.message.toolName
              runningRef.current.delete(ev.message.toolUseId)
              setRunningTools([...runningRef.current.values()])
              pushItem({
                type: 'tool',
                display,
                result: ev.message.displayResult,
                isError: ev.message.isError,
              })
              setTodos([...session.todos])
              break
            }
            case 'info':
              pushItem({ type: 'info', text: ev.message.text, level: ev.message.level })
              break
          }
        }
      } catch (e) {
        addInfo(`内部错误：${(e as Error).message}`, 'error')
      } finally {
        setIsWorking(false)
        setStreamText('')
        runningRef.current.clear()
        setRunningTools([])
        abortRef.current = null
        session.save()
        const queued = queueRef.current.shift()
        if (queued) setTimeout(() => handleSubmitRef.current(queued), 0)
      }
    },
    [session, pushItem, addInfo, requestPermission],
  )

  const commandCtx: CommandContext = useMemo(
    () => ({
      session,
      addInfo,
      clearMessages: () => {
        session.messages.splice(0, session.messages.length)
        session.costTracker.lastContextTokens = 0
        session.todos.splice(0, session.todos.length)
        setTodos([])
        setStaticItems([banner(session)])
      },
      // 命令场景下用户敲的命令已被 handleSubmit 回显，这里跳过二次回显
      submitPrompt: (prompt, display) => void runQuery(prompt, display, true),
      exit: doExit,
    }),
    [session, addInfo, runQuery, doExit],
  )

  const handleSubmit = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text) return
      setInput('')
      setCursor(0)
      if (isWorking) {
        queueRef.current.push(text)
        addInfo(`⧖ 已排队，当前任务结束后执行：${text}`)
        return
      }
      histIdxRef.current = null
      appendHistory(text, session.cwd)
      if (historyRef.current[historyRef.current.length - 1] !== text) historyRef.current.push(text)

      if (text.startsWith('/')) {
        const [name, ...rest] = text.slice(1).split(/\s+/)
        const cmd = findCommand(name)
        if (!cmd) {
          addInfo(`未知命令 /${name}，输入 /help 查看可用命令`, 'error')
          return
        }
        pushItem({ type: 'user', text })
        void cmd.run(rest.join(' '), commandCtx)
        return
      }
      void runQuery(text)
    },
    [isWorking, addInfo, session.cwd, pushItem, commandCtx, runQuery],
  )

  // —— slash 命令补全 ——
  const suggestions = useMemo(() => {
    if (!input.startsWith('/') || input.includes(' ')) return []
    return commands.filter(c => `/${c.name}`.startsWith(input)).slice(0, 6)
  }, [input])

  const completeSuggestion = useCallback(() => {
    if (suggestions.length > 0) {
      const next = `/${suggestions[0].name} `
      setInput(next)
      setCursor(next.length)
    }
  }, [suggestions])

  // —— 历史导航 ——
  const onUp = useCallback(() => {
    const h = historyRef.current
    if (h.length === 0) return
    if (histIdxRef.current === null) {
      draftRef.current = input
      histIdxRef.current = h.length - 1
    } else if (histIdxRef.current > 0) {
      histIdxRef.current -= 1
    }
    const v = h[histIdxRef.current]
    setInput(v)
    setCursor(v.length)
  }, [input])

  const onDown = useCallback(() => {
    const h = historyRef.current
    if (histIdxRef.current === null) return
    if (histIdxRef.current < h.length - 1) {
      histIdxRef.current += 1
      const v = h[histIdxRef.current]
      setInput(v)
      setCursor(v.length)
    } else {
      histIdxRef.current = null
      setInput(draftRef.current)
      setCursor(draftRef.current.length)
    }
  }, [])

  // —— 全局快捷键 ——
  useInput((char, key) => {
    // 权限对话框打开时，Esc 由对话框处理（= 拒绝），不在这里中断整个任务
    if (key.escape && isWorking && !perm) {
      abortRef.current?.abort()
      return
    }
    if (key.ctrl && char === 'c') {
      if (isWorking) {
        abortRef.current?.abort()
      } else if (input) {
        setInput('')
        setCursor(0)
      } else if (exitHint) {
        doExit()
      } else {
        setExitHint(true)
        setTimeout(() => setExitHint(false), 2000)
      }
      return
    }
    if (key.ctrl && char === 'd' && !input) {
      doExit()
    }
  })

  useEffect(() => {
    handleSubmitRef.current = handleSubmit
  }, [handleSubmit])

  // 启动时的初始 prompt（gyuan "做点什么"）
  const initialSent = useRef(false)
  useEffect(() => {
    if (props.initialPrompt && !initialSent.current) {
      initialSent.current = true
      handleSubmit(props.initialPrompt)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Box flexDirection="column">
      <Static items={staticItems}>{item => <MessageView key={item.id} item={item} />}</Static>

      {streamText.trim() !== '' && (
        <Box marginTop={1}>
          <Text>
            <Text color="white">{'● '}</Text>
            {renderMarkdown(streamText)}
          </Text>
        </Box>
      )}

      {runningTools.map((d, i) => (
        <Box key={i} marginTop={i === 0 ? 1 : 0}>
          <Text color="yellow">{'⏺ '}</Text>
          <Text>{d}</Text>
          <Text dimColor> 执行中…</Text>
        </Box>
      ))}

      <TodoPanel todos={todos} />

      {isWorking && !perm && (
        <Box marginTop={1}>
          <Spinner />
        </Box>
      )}

      <Box marginTop={1} flexDirection="column">
        {perm ? (
          <PermissionPrompt request={perm.request} onAnswer={perm.resolve} />
        ) : (
          <>
            <TextInput
              value={input}
              cursor={cursor}
              onChange={(v, c) => {
                setInput(v)
                setCursor(c)
                if (histIdxRef.current !== null) histIdxRef.current = null
              }}
              onSubmit={handleSubmit}
              onUp={onUp}
              onDown={onDown}
              onTab={completeSuggestion}
              focus={!perm}
              placeholder={isWorking ? '执行中…（Esc 中断）' : '想做点什么？/help 查看命令'}
            />
            {suggestions.length > 0 && (
              <Box flexDirection="column" paddingLeft={2}>
                {suggestions.map(s => (
                  <Text key={s.name} dimColor>
                    /{s.name.padEnd(10)} {s.description}
                  </Text>
                ))}
              </Box>
            )}
          </>
        )}
        <Box>
          <Text dimColor>
            {exitHint
              ? '再按一次 Ctrl+C 退出'
              : `${session.model} · ${session.providerName} · ${shortPath(session.cwd)}${
                  session.permissionMode !== 'default' ? ` · ${session.permissionMode}` : ''
                }`}
          </Text>
        </Box>
      </Box>
    </Box>
  )
}

function banner(session: Session): DisplayItem {
  const lines = [
    `✻ Gyuan Code v${VERSION}`,
    `模型 ${session.model} · provider ${session.providerName}`,
    `目录 ${shortPath(session.cwd)}`,
  ]
  if (session.notice) lines.push(`⚠ ${session.notice}`)
  return { id: genId('item'), type: 'banner', lines }
}

function shortPath(p: string): string {
  const home = process.env.HOME
  return home && p.startsWith(home) ? '~' + p.slice(home.length) : p
}
