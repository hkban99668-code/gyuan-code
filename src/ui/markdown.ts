import { Lexer } from 'marked'
import chalk from 'chalk'

/** marked lexer token → ANSI 字符串。任何异常都回退为原文，保证渲染永不崩。 */
export function renderMarkdown(src: string): string {
  try {
    const tokens = Lexer.lex(src, { gfm: true })
    return renderBlocks(tokens as MdToken[]).replace(/\n{3,}/g, '\n\n').trimEnd()
  } catch {
    return src
  }
}

type MdToken = {
  type: string
  raw?: string
  text?: string
  depth?: number
  lang?: string
  tokens?: MdToken[]
  items?: MdToken[]
  ordered?: boolean
  start?: number
  header?: Array<{ text: string; tokens?: MdToken[] }>
  rows?: Array<Array<{ text: string; tokens?: MdToken[] }>>
  href?: string
}

function renderBlocks(tokens: MdToken[], indent = ''): string {
  let out = ''
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': {
        const text = renderInline(t.tokens ?? [])
        out += indent + (t.depth === 1 ? chalk.bold.underline(text) : chalk.bold(text)) + '\n\n'
        break
      }
      case 'paragraph':
        out += indent + renderInline(t.tokens ?? []) + '\n\n'
        break
      case 'code': {
        const lines = (t.text ?? '').split('\n')
        const lang = t.lang ? chalk.dim(` ${t.lang}`) : ''
        out += indent + chalk.dim('╭─') + lang + '\n'
        for (const l of lines) out += indent + chalk.dim('│ ') + chalk.cyan(l) + '\n'
        out += indent + chalk.dim('╰─') + '\n\n'
        break
      }
      case 'blockquote':
        out +=
          renderBlocks(t.tokens ?? [], indent)
            .trimEnd()
            .split('\n')
            .map(l => indent + chalk.dim('▌ ') + l.trimStart())
            .join('\n') + '\n\n'
        break
      case 'list': {
        const items = t.items ?? []
        items.forEach((item, i) => {
          const marker = t.ordered ? `${(t.start || 1) + i}. ` : '- '
          const body = renderBlocks(item.tokens ?? [], '').trimEnd()
          const lines = body.split('\n')
          out += indent + chalk.dim(marker) + (lines[0] ?? '') + '\n'
          for (const l of lines.slice(1)) out += indent + ' '.repeat(marker.length) + l + '\n'
        })
        out += '\n'
        break
      }
      case 'table': {
        const header = (t.header ?? []).map(h => chalk.bold(renderInline(h.tokens ?? [{ type: 'text', text: h.text }])))
        out += indent + header.join(chalk.dim(' │ ')) + '\n'
        out += indent + chalk.dim('─'.repeat(Math.min(60, header.join(' │ ').length || 10))) + '\n'
        for (const row of t.rows ?? []) {
          out += indent + row.map(c => renderInline(c.tokens ?? [{ type: 'text', text: c.text }])).join(chalk.dim(' │ ')) + '\n'
        }
        out += '\n'
        break
      }
      case 'hr':
        out += indent + chalk.dim('─'.repeat(40)) + '\n\n'
        break
      case 'space':
        break
      case 'text':
        out += indent + (t.tokens ? renderInline(t.tokens) : unescapeHtml(t.text ?? '')) + '\n'
        break
      default:
        out += indent + unescapeHtml(t.raw ?? t.text ?? '') + '\n'
    }
  }
  return out
}

function renderInline(tokens: MdToken[]): string {
  let out = ''
  for (const t of tokens) {
    switch (t.type) {
      case 'strong':
        out += chalk.bold(renderInline(t.tokens ?? []))
        break
      case 'em':
        out += chalk.italic(renderInline(t.tokens ?? []))
        break
      case 'del':
        out += chalk.strikethrough(renderInline(t.tokens ?? []))
        break
      case 'codespan':
        out += chalk.cyan(unescapeHtml(t.text ?? ''))
        break
      case 'link':
        out += chalk.underline.blue(renderInline(t.tokens ?? []) || t.href || '')
        break
      case 'br':
        out += '\n'
        break
      case 'escape':
      case 'text':
        out += t.tokens ? renderInline(t.tokens) : unescapeHtml(t.text ?? '')
        break
      default:
        out += unescapeHtml(t.raw ?? t.text ?? '')
    }
  }
  return out
}

function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}
