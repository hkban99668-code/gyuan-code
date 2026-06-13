import { useEffect, useState } from 'react'
import { Text } from 'ink'

const FRAMES = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']
const VERBS = ['思考中', '处理中', '酝酿中', '推演中']

export function Spinner() {
  const [frame, setFrame] = useState(0)
  const [startedAt] = useState(() => Date.now())
  const [verb] = useState(() => VERBS[Math.floor(Math.random() * VERBS.length)])
  const [, setTick] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setFrame(f => (f + 1) % FRAMES.length)
      setTick(t => t + 1)
    }, 120)
    return () => clearInterval(id)
  }, [])

  const secs = Math.floor((Date.now() - startedAt) / 1000)
  return (
    <Text color="yellow">
      {FRAMES[frame]} {verb}… <Text dimColor>({secs}s · esc 中断)</Text>
    </Text>
  )
}
