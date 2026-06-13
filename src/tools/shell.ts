import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import crypto from 'node:crypto'

export type ShellResult = {
  output: string
  exitCode: number
  timedOut: boolean
}

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_TIMEOUT_MS = 600_000
export const MAX_OUTPUT_CHARS = 50_000

/**
 * 持久 shell：跨调用保留 cwd、环境变量与 shell 函数。
 * 协议：写入命令后追加 sentinel echo，stdout 中读到 sentinel 即命令结束（携带退出码）。
 * 超时或 sentinel 被吞（如未闭合引号）时杀掉进程并重建。
 */
export class PersistentShell {
  private proc: ChildProcessWithoutNullStreams | null = null
  private busy = false
  private initialCwd: string

  constructor(cwd: string) {
    this.initialCwd = cwd
  }

  private ensureProc(): ChildProcessWithoutNullStreams {
    if (this.proc && this.proc.exitCode === null && !this.proc.killed) return this.proc
    const shellBin = process.env.SHELL || '/bin/bash'
    this.proc = spawn(shellBin, ['-l'], {
      cwd: this.initialCwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PAGER: 'cat', GIT_PAGER: 'cat', NO_COLOR: '1' },
      detached: true, // 独立进程组，便于超时整组击杀
    })
    this.proc.on('error', () => {
      this.proc = null
    })
    return this.proc
  }

  async exec(command: string, timeoutMs = DEFAULT_TIMEOUT_MS, signal?: AbortSignal): Promise<ShellResult> {
    if (this.busy) {
      return { output: '上一条命令仍在执行中', exitCode: 1, timedOut: false }
    }
    this.busy = true
    try {
      return await this.execInner(command, Math.min(timeoutMs, MAX_TIMEOUT_MS), signal)
    } finally {
      this.busy = false
    }
  }

  private execInner(command: string, timeoutMs: number, signal?: AbortSignal): Promise<ShellResult> {
    const proc = this.ensureProc()
    const sentinel = `__GYUAN_DONE_${crypto.randomBytes(6).toString('hex')}__`
    let stdout = ''
    let stderr = ''
    let settled = false

    return new Promise(resolve => {
      const finish = (result: ShellResult) => {
        if (settled) return
        settled = true
        cleanup()
        resolve(result)
      }

      const killAndRespawn = () => {
        if (this.proc) {
          try {
            process.kill(-this.proc.pid!, 'SIGKILL')
          } catch {
            this.proc.kill('SIGKILL')
          }
          this.proc = null
        }
      }

      const onStdout = (chunk: Buffer) => {
        stdout += chunk.toString()
        const idx = stdout.indexOf(sentinel)
        if (idx >= 0) {
          const after = stdout.slice(idx + sentinel.length)
          const exitCode = parseInt(after.trim().split(/\s/)[0] ?? '0', 10) || 0
          const body = stdout.slice(0, idx)
          // 给 stderr 50ms 缓冲时间
          setTimeout(() => {
            finish({ output: combine(body, stderr), exitCode, timedOut: false })
          }, 50)
        }
      }
      const onStderr = (chunk: Buffer) => {
        stderr += chunk.toString()
      }
      const onExit = () => {
        finish({ output: combine(stdout, stderr) || 'shell 进程意外退出', exitCode: 1, timedOut: false })
      }
      const onAbort = () => {
        killAndRespawn()
        finish({ output: combine(stdout, stderr) + '\n[已被用户中断]', exitCode: 130, timedOut: false })
      }

      const timer = setTimeout(() => {
        killAndRespawn()
        finish({
          output: combine(stdout, stderr) + `\n[命令超时（${Math.round(timeoutMs / 1000)}s），shell 已重建]`,
          exitCode: 124,
          timedOut: true,
        })
      }, timeoutMs)

      const cleanup = () => {
        clearTimeout(timer)
        proc.stdout.off('data', onStdout)
        proc.stderr.off('data', onStderr)
        proc.off('exit', onExit)
        signal?.removeEventListener('abort', onAbort)
      }

      proc.stdout.on('data', onStdout)
      proc.stderr.on('data', onStderr)
      proc.on('exit', onExit)
      signal?.addEventListener('abort', onAbort)

      proc.stdin.write(`${command}\necho "${sentinel} $?"\n`)
    })
  }

  dispose(): void {
    if (this.proc) {
      try {
        process.kill(-this.proc.pid!, 'SIGKILL')
      } catch {
        this.proc.kill('SIGKILL')
      }
      this.proc = null
    }
  }
}

function combine(stdout: string, stderr: string): string {
  let out = stdout
  if (stderr.trim()) out += (out.trim() ? '\n' : '') + stderr
  return out.trim()
}

export function truncateOutput(text: string, max = MAX_OUTPUT_CHARS): string {
  if (text.length <= max) return text
  return text.slice(0, max) + `\n... [输出过长，已截断 ${text.length - max} 字符]`
}
