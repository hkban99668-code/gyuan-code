import { Box, Text } from 'ink'
import { renderMarkdown } from '../markdown.js'

export type DisplayItem =
  | { id: string; type: 'banner'; lines: string[] }
  | { id: string; type: 'user'; text: string }
  | { id: string; type: 'assistant'; text: string }
  | { id: string; type: 'tool'; display: string; result: string; isError: boolean }
  | { id: string; type: 'info'; text: string; level: 'info' | 'error' }

const MAX_RESULT_LINES = 6

export function MessageView({ item }: { item: DisplayItem }) {
  switch (item.type) {
    case 'banner':
      return (
        <Box flexDirection="column" borderStyle="round" borderColor="yellow" paddingX={1} marginBottom={1}>
          {item.lines.map((l, i) => (
            <Text key={i} dimColor={i > 0}>
              {i === 0 ? <Text color="yellow">{l}</Text> : l}
            </Text>
          ))}
        </Box>
      )
    case 'user':
      return (
        <Box marginTop={1}>
          <Text dimColor>{'> '}</Text>
          <Text dimColor>{item.text}</Text>
        </Box>
      )
    case 'assistant':
      return (
        <Box marginTop={1}>
          <Text>
            <Text color="white">{'● '}</Text>
            {renderMarkdown(item.text)}
          </Text>
        </Box>
      )
    case 'tool': {
      const lines = item.result.split('\n')
      const shown = lines.slice(0, MAX_RESULT_LINES)
      const omitted = lines.length - shown.length
      return (
        <Box flexDirection="column" marginTop={1}>
          <Text>
            <Text color={item.isError ? 'red' : 'green'}>{'● '}</Text>
            <Text bold>{item.display}</Text>
          </Text>
          {shown.map((l, i) => (
            <Text key={i} dimColor>
              {i === 0 ? '  ⎿ ' : '    '}
              {l}
            </Text>
          ))}
          {omitted > 0 && <Text dimColor>{`    … 还有 ${omitted} 行`}</Text>}
        </Box>
      )
    }
    case 'info':
      return (
        <Box marginTop={1}>
          <Text color={item.level === 'error' ? 'red' : undefined} dimColor={item.level !== 'error'}>
            {item.text}
          </Text>
        </Box>
      )
  }
}
