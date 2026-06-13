import { Box, Text, useInput } from 'ink'

/**
 * 受控输入框：value/cursor 由父组件持有。
 * 支持光标移动、行内编辑快捷键（ctrl+a/e/u/k/w）、上下键回调（历史/补全）、tab 回调（补全）。
 */
export function TextInput(props: {
  value: string
  cursor: number
  onChange: (value: string, cursor: number) => void
  onSubmit: (value: string) => void
  onUp?: () => void
  onDown?: () => void
  onTab?: () => void
  focus: boolean
  placeholder?: string
}) {
  const { value, cursor, onChange } = props

  useInput(
    (input, key) => {
      if (key.return) {
        props.onSubmit(value)
        return
      }
      if (key.upArrow) {
        props.onUp?.()
        return
      }
      if (key.downArrow) {
        props.onDown?.()
        return
      }
      if (key.tab) {
        props.onTab?.()
        return
      }
      if (key.leftArrow) {
        onChange(value, Math.max(0, cursor - 1))
        return
      }
      if (key.rightArrow) {
        onChange(value, Math.min(value.length, cursor + 1))
        return
      }
      if (key.backspace || key.delete) {
        if (cursor > 0) onChange(value.slice(0, cursor - 1) + value.slice(cursor), cursor - 1)
        return
      }
      if (key.ctrl) {
        if (input === 'a') onChange(value, 0)
        else if (input === 'e') onChange(value, value.length)
        else if (input === 'u') onChange(value.slice(cursor), 0)
        else if (input === 'k') onChange(value.slice(0, cursor), cursor)
        else if (input === 'w') {
          const before = value.slice(0, cursor).replace(/\S+\s*$/, '')
          onChange(before + value.slice(cursor), before.length)
        }
        return
      }
      if (input && !key.meta && !key.escape) {
        // 粘贴/自动化输入会一次性进来多个字符；末尾的回车视为提交，中间的回车转为换行
        let chunk = input
        let submit = false
        if (/[\r\n]$/.test(chunk)) {
          submit = true
          chunk = chunk.replace(/[\r\n]+$/, '')
        }
        chunk = chunk.replace(/\r/g, '\n')
        const next = value.slice(0, cursor) + chunk + value.slice(cursor)
        if (submit) props.onSubmit(next)
        else onChange(next, cursor + chunk.length)
      }
    },
    { isActive: props.focus },
  )

  const before = value.slice(0, cursor)
  const at = value[cursor] ?? ' '
  const after = value.slice(cursor + 1)

  return (
    <Box borderStyle="round" borderColor="gray" paddingX={1}>
      <Text color="cyan">{'> '}</Text>
      {value.length === 0 && props.placeholder ? (
        <Text>
          <Text inverse> </Text>
          <Text dimColor>{props.placeholder}</Text>
        </Text>
      ) : (
        <Text>
          {before}
          <Text inverse>{at}</Text>
          {after}
        </Text>
      )}
    </Box>
  )
}
