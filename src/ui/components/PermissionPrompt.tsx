import { Box, Text } from 'ink'
import { Select } from './Select.js'
import type { PermissionRequest } from '../../core/query.js'

export function PermissionPrompt(props: {
  request: PermissionRequest
  onAnswer: (answer: 'allow' | 'always' | 'deny') => void
}) {
  const { request } = props
  const command =
    request.toolName === 'Bash' ? String((request.input as { command?: string })?.command ?? '') : null

  return (
    <Box flexDirection="column" borderStyle="round" borderColor="yellow" paddingX={1}>
      <Text bold color="yellow">
        权限请求
      </Text>
      <Text>{request.display}</Text>
      {command && command.length > 80 && (
        <Box marginTop={1}>
          <Text dimColor>{command.slice(0, 500)}</Text>
        </Box>
      )}
      <Box marginTop={1} flexDirection="column">
        <Select
          escapeValue="deny"
          options={[
            { label: '允许', value: 'allow', hotkey: 'y' },
            { label: `允许，且本项目不再询问（${request.suggestRule}）`, value: 'always', hotkey: 'a' },
            { label: '拒绝，并告诉 Gyuan 换个做法 (esc)', value: 'deny', hotkey: 'n' },
          ]}
          onSelect={v => props.onAnswer(v as 'allow' | 'always' | 'deny')}
        />
      </Box>
    </Box>
  )
}
