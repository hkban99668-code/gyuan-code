/** 把 callback 风格的事件流桥接成 async iterable，供 query 主循环消费 provider 流式事件。 */
export class AsyncQueue<T> implements AsyncIterable<T> {
  private buffer: T[] = []
  private waiters: Array<(r: IteratorResult<T>) => void> = []
  private closed = false

  push(item: T): void {
    if (this.closed) return
    const waiter = this.waiters.shift()
    if (waiter) waiter({ value: item, done: false })
    else this.buffer.push(item)
  }

  close(): void {
    this.closed = true
    for (const w of this.waiters.splice(0)) w({ value: undefined as never, done: true })
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.buffer.length > 0) {
          return Promise.resolve({ value: this.buffer.shift() as T, done: false })
        }
        if (this.closed) return Promise.resolve({ value: undefined as never, done: true })
        return new Promise(resolve => this.waiters.push(resolve))
      },
    }
  }
}
