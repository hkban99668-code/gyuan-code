import { useState } from 'react'
import { Box, Text, useInput } from 'ink'

export type SelectOption = {
  label: string
  value: string
  /** 单键快捷键，如 y/a/n */
  hotkey?: string
}

export function Select(props: {
  options: SelectOption[]
  onSelect: (value: string) => void
  /** esc 时返回的值（通常是拒绝/取消） */
  escapeValue?: string
}) {
  const [index, setIndex] = useState(0)

  useInput((input, key) => {
    if (key.upArrow) setIndex(i => (i - 1 + props.options.length) % props.options.length)
    else if (key.downArrow) setIndex(i => (i + 1) % props.options.length)
    else if (key.return) props.onSelect(props.options[index].value)
    else if (key.escape && props.escapeValue !== undefined) props.onSelect(props.escapeValue)
    else if (input) {
      const num = parseInt(input, 10)
      if (num >= 1 && num <= props.options.length) {
        props.onSelect(props.options[num - 1].value)
        return
      }
      const hot = props.options.find(o => o.hotkey === input.toLowerCase())
      if (hot) props.onSelect(hot.value)
    }
  })

  return (
    <Box flexDirection="column">
      {props.options.map((o, i) => (
        <Text key={o.value} color={i === index ? 'cyan' : undefined} dimColor={i !== index}>
          {i === index ? '❯ ' : '  '}
          {i + 1}. {o.label}
        </Text>
      ))}
    </Box>
  )
}
