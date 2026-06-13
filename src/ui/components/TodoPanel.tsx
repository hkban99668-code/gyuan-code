import { Box, Text } from 'ink'
import type { TodoItem } from '../../types.js'

export function TodoPanel({ todos }: { todos: TodoItem[] }) {
  if (todos.length === 0) return null
  return (
    <Box flexDirection="column" marginTop={1}>
      {todos.map((t, i) => {
        if (t.status === 'completed')
          return (
            <Text key={i} dimColor strikethrough>
              {'  ☒ '}
              {t.content}
            </Text>
          )
        if (t.status === 'in_progress')
          return (
            <Text key={i} color="cyan" bold>
              {'  ▸ '}
              {t.content}
            </Text>
          )
        return (
          <Text key={i}>
            {'  ☐ '}
            {t.content}
          </Text>
        )
      })}
    </Box>
  )
}
