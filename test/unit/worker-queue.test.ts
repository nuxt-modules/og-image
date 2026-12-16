import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { createWorkerQueue } from '../../src/runtime/server/og-image/bindings/worker-queue'

interface Message {
  id: number
  failDispatch?: boolean
  value: string
}

interface Response {
  value: string
}

function createTestWorker(options: { crash?: boolean, ready?: boolean, respond?: boolean, responseDelay?: number } = {}) {
  const emitter = new EventEmitter()
  const worker = {
    exit: () => emitter.emit('exit', 1),
    on: (event: string, listener: (...args: any[]) => void) => {
      emitter.on(event, listener)
      return worker
    },
    postMessage: vi.fn((value: unknown) => {
      const message = value as Message
      if (message.failDispatch)
        throw new DOMException('could not be cloned', 'DataCloneError')
      if (options.crash) {
        queueMicrotask(() => emitter.emit('error', new Error('worker crashed')))
      }
      else if (options.respond !== false) {
        setTimeout(() => emitter.emit('message', { _tag: 'response', id: message.id, payload: { value: message.value } }), options.responseDelay ?? 0)
      }
    }),
    removeAllListeners: () => {
      emitter.removeAllListeners()
      return worker
    },
    terminate: vi.fn(() => Promise.resolve(0)),
    unref: vi.fn(() => worker),
  }

  if (options.ready !== false)
    queueMicrotask(() => emitter.emit('message', { _tag: 'ready' }))

  return worker
}

function enqueueValue(queue: ReturnType<typeof createWorkerQueue<Message, Response>>, value: string, failDispatch = false) {
  return queue.enqueue(({ id }) => ({ id, value, failDispatch })).then(response => response.value)
}

function createSlowExitQueue(timeout = 100) {
  const exit = Promise.withResolvers<number>()
  const worker = createTestWorker({ respond: false })
  worker.terminate.mockReturnValue(exit.promise)
  const createWorker = vi.fn(() => createTestWorker()).mockReturnValueOnce(worker)
  const queue = createWorkerQueue<Message, Response>({ createWorker, executionTimeout: timeout, startupTimeout: timeout, label: 'test' })
  return { createWorker, exit, queue, worker }
}

describe('worker queue', () => {
  it('uses the idle worker after cancellation and replaces the other only on demand', async () => {
    const createWorker = vi.fn(() => createTestWorker())
      .mockImplementationOnce(() => createTestWorker({ respond: false }))
    const queue = createWorkerQueue<Message, Response>({ createWorker, concurrency: 2, executionTimeout: 1000, startupTimeout: 1000, label: 'test' })
    const controller = new AbortController()
    const first = queue.enqueue(({ id }) => ({ id, value: 'first' }), controller.signal)
    await expect(enqueueValue(queue, 'second')).resolves.toBe('second')
    controller.abort(new Error('expired'))
    await expect(first).rejects.toThrow('expired')

    await expect(enqueueValue(queue, 'next')).resolves.toBe('next')
    expect(createWorker).toHaveBeenCalledTimes(2)
    await expect(Promise.all([enqueueValue(queue, 'a'), enqueueValue(queue, 'b')])).resolves.toEqual(['a', 'b'])
    expect(createWorker).toHaveBeenCalledTimes(3)
    queue.shutdown()
  })

  it('lets the next free worker drain pending renders while another is busy', async () => {
    const slow = createTestWorker({ respond: false })
    const fast = createTestWorker()
    const createWorker = vi.fn(() => fast).mockReturnValueOnce(slow)
    const queue = createWorkerQueue<Message, Response>({ createWorker, concurrency: 2, executionTimeout: 1000, startupTimeout: 1000, label: 'test' })
    const first = enqueueValue(queue, 'slow')
    const rejected = expect(first).rejects.toThrow('terminated')
    expect(createWorker).toHaveBeenCalledOnce()
    try {
      await expect(Promise.all([enqueueValue(queue, 'second'), enqueueValue(queue, 'third')])).resolves.toEqual(['second', 'third'])
      expect(createWorker).toHaveBeenCalledTimes(2)
    }
    finally {
      queue.shutdown()
      await rejected
    }
    expect(fast.terminate).toHaveBeenCalledOnce()
    expect(slow.terminate).toHaveBeenCalledOnce()
  })

  it('keeps serving work on one worker when the other fails to terminate', async () => {
    const slow = createTestWorker({ respond: false })
    slow.terminate.mockRejectedValue(new Error('termination failed'))
    const createWorker = vi.fn(() => createTestWorker()).mockReturnValueOnce(slow)
    const queue = createWorkerQueue<Message, Response>({ createWorker, concurrency: 2, executionTimeout: 1000, startupTimeout: 1000, label: 'test' })
    const active = new AbortController()
    const queued = new AbortController()
    const first = queue.enqueue(({ id }) => ({ id, value: 'first' }), active.signal)
    const second = enqueueValue(queue, 'second')
    const third = queue.enqueue(({ id }) => ({ id, value: 'third' }), queued.signal)
    const fourth = enqueueValue(queue, 'fourth')
    const results = Promise.allSettled([first, second, third, fourth])
    queued.abort(new Error('queued'))
    active.abort(new Error('active'))
    expect(await results).toEqual([
      { status: 'rejected', reason: active.signal.reason },
      { status: 'fulfilled', value: 'second' },
      { status: 'rejected', reason: queued.signal.reason },
      { status: 'fulfilled', value: 'fourth' },
    ])
    await expect(enqueueValue(queue, 'next')).resolves.toBe('next')
    expect(createWorker).toHaveBeenCalledTimes(2)
    queue.shutdown()
  })

  it('rejects an already canceled job without starting a worker', async () => {
    const createWorker = vi.fn(() => createTestWorker())
    const queue = createWorkerQueue<Message, Response>({ createWorker, executionTimeout: 100, startupTimeout: 100, label: 'test' })
    const reason = new Error('request timed out')
    await expect(queue.enqueue(({ id }) => ({ id, value: 'canceled' }), AbortSignal.abort(reason))).rejects.toBe(reason)
    expect(createWorker).not.toHaveBeenCalled()
    queue.shutdown()
  })

  it('removes a canceled queued job without interrupting its neighbours', async () => {
    const worker = createTestWorker({ responseDelay: 10 })
    const queue = createWorkerQueue<Message, Response>({ createWorker: () => worker, executionTimeout: 100, startupTimeout: 100, label: 'test' })
    const controller = new AbortController()
    const first = enqueueValue(queue, 'first')
    const canceled = queue.enqueue(({ id }) => ({ id, value: 'canceled' }), controller.signal)
    const rejected = expect(canceled).rejects.toThrow('request timed out')
    const last = enqueueValue(queue, 'last')
    controller.abort(new Error('request timed out'))
    await rejected
    await expect(Promise.all([first, last])).resolves.toEqual(['first', 'last'])
    expect(worker.postMessage.mock.calls.map(([message]) => (message as Message).value)).toEqual(['first', 'last'])
    expect(worker.terminate).not.toHaveBeenCalled()
    queue.shutdown()
  })

  it.each([false, true])('cancels an active job while ready is %s and resumes on a fresh worker', async (ready) => {
    const worker = createTestWorker({ ready, respond: false })
    let workers = 0
    const queue = createWorkerQueue<Message, Response>({ createWorker: () => ++workers === 1 ? worker : createTestWorker(), executionTimeout: 100, startupTimeout: 100, label: 'test' })
    const controller = new AbortController()
    const canceled = queue.enqueue(({ id }) => ({ id, value: 'canceled' }), controller.signal)
    const rejected = expect(canceled).rejects.toThrow('request timed out')
    const next = enqueueValue(queue, 'next')
    await Promise.resolve()
    controller.abort(new Error('request timed out'))
    await rejected
    await expect(next).resolves.toBe('next')
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(workers).toBe(2)
    queue.shutdown()
  })

  it('rejects a canceled render immediately but waits for worker exit before replacing it', async () => {
    const { createWorker, exit, queue, worker } = createSlowExitQueue()
    const controller = new AbortController()
    const canceled = queue.enqueue(({ id }) => ({ id, value: 'active' }), controller.signal)
    const next = enqueueValue(queue, 'next')
    await Promise.resolve()
    expect(worker.postMessage).toHaveBeenCalledOnce()
    controller.abort(new Error('request timed out'))
    await expect(canceled).rejects.toThrow('request timed out')
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(createWorker).toHaveBeenCalledOnce()

    worker.exit()
    exit.resolve(0)
    await expect(next).resolves.toBe('next')
    expect(createWorker).toHaveBeenCalledTimes(2)
    queue.shutdown()
  })

  it('honors queued cancellation and shutdown while a worker exits', async () => {
    const { createWorker, exit, queue, worker } = createSlowExitQueue()
    const active = new AbortController()
    const render = queue.enqueue(({ id }) => ({ id, value: 'active' }), active.signal)
    active.abort(new Error('canceled'))
    await expect(render).rejects.toThrow('canceled')

    const queued = new AbortController()
    const canceled = queue.enqueue(({ id }) => ({ id, value: 'queued' }), queued.signal)
    const last = enqueueValue(queue, 'last')
    queued.abort(new Error('queue expired'))
    await expect(canceled).rejects.toThrow('queue expired')
    queue.shutdown()
    await expect(last).rejects.toThrow('worker terminated')
    exit.resolve(0)
    await exit.promise
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(createWorker).toHaveBeenCalledOnce()
  })

  it('recovers after a worker exits even if termination failed', async () => {
    const { createWorker, exit, queue, worker } = createSlowExitQueue()
    const controller = new AbortController()
    const render = queue.enqueue(({ id }) => ({ id, value: 'active' }), controller.signal)
    const queued = enqueueValue(queue, 'queued')
    controller.abort(new Error('canceled'))
    await expect(render).rejects.toThrow('canceled')
    exit.reject(new Error('termination failed'))
    await expect(queued).rejects.toThrow('termination failed')
    expect(createWorker).toHaveBeenCalledOnce()

    worker.exit()
    await expect(enqueueValue(queue, 'recovered')).resolves.toBe('recovered')
    expect(createWorker).toHaveBeenCalledTimes(2)
    queue.shutdown()
  })

  it('bounds the wait for a stuck worker and recovers after it exits', async () => {
    const { createWorker, exit, queue } = createSlowExitQueue(10)
    const active = enqueueValue(queue, 'active')
    const queued = enqueueValue(queue, 'queued')
    await expect(active).rejects.toThrow('render timed out')
    await expect(queued).rejects.toThrow('worker termination timed out')
    await expect(enqueueValue(queue, 'late')).rejects.toThrow('worker termination timed out')
    expect(createWorker).toHaveBeenCalledOnce()

    exit.resolve(0)
    await exit.promise
    await expect(enqueueValue(queue, 'recovered')).resolves.toBe('recovered')
    queue.shutdown()
  })

  it('unrefs startup and execution guard timers', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const queue = createWorkerQueue<Message, Response>({ createWorker: () => createTestWorker({ respond: false }), executionTimeout: 1000, startupTimeout: 1000, label: 'test' })
    const result = enqueueValue(queue, 'active')
    const rejected = expect(result).rejects.toThrow('terminated')
    await Promise.resolve()
    const referenced = timers.mock.results.map(result => result.value.hasRef())
    queue.shutdown()
    timers.mockRestore()
    await rejected
    expect(referenced).toEqual([false, false])
  })

  it('starts the execution timeout only after each queued job is dispatched', async () => {
    const queue = createWorkerQueue<Message, Response>({
      createWorker: () => createTestWorker({ responseDelay: 15 }),
      executionTimeout: 30,
      startupTimeout: 30,
      label: 'test',
    })

    const started = Date.now()
    await expect(Promise.all([
      enqueueValue(queue, 'one'),
      enqueueValue(queue, 'two'),
      enqueueValue(queue, 'three'),
    ])).resolves.toEqual(['one', 'two', 'three'])
    expect(Date.now() - started).toBeGreaterThan(30)
    queue.shutdown()
  })

  it('rejects a synchronous dispatch failure and continues queued work', async () => {
    const createWorker = vi.fn(() => createTestWorker())
    const queue = createWorkerQueue<Message, Response>({
      createWorker,
      executionTimeout: 100,
      startupTimeout: 100,
      label: 'test',
    })

    const settled = await Promise.allSettled([
      enqueueValue(queue, 'bad', true),
      enqueueValue(queue, 'good'),
    ])

    expect(settled[0]).toMatchObject({ status: 'rejected', reason: { name: 'DataCloneError' } })
    expect(settled[1]).toEqual({ status: 'fulfilled', value: 'good' })
    expect(createWorker).toHaveBeenCalledTimes(2)
    queue.shutdown()
  })

  it('fails only a timed out render and continues queued work on a fresh worker', async () => {
    let workers = 0
    const queue = createWorkerQueue<Message, Response>({
      createWorker: () => createTestWorker({ respond: ++workers > 1 }),
      executionTimeout: 10,
      startupTimeout: 100,
      label: 'test',
    })

    const settled = await Promise.allSettled([
      enqueueValue(queue, 'stuck'),
      enqueueValue(queue, 'good'),
    ])

    expect(settled[0]).toMatchObject({ status: 'rejected', reason: { message: 'test render timed out after 10ms' } })
    expect(settled[1]).toEqual({ status: 'fulfilled', value: 'good' })
    expect(workers).toBe(2)
    queue.shutdown()
  })

  it('retries a crashed active job and preserves queued work', async () => {
    let workers = 0
    const queue = createWorkerQueue<Message, Response>({
      createWorker: () => createTestWorker({ crash: ++workers === 1 }),
      executionTimeout: 100,
      startupTimeout: 100,
      label: 'test',
    })

    await expect(Promise.all([
      enqueueValue(queue, 'retried'),
      enqueueValue(queue, 'queued'),
    ])).resolves.toEqual(['retried', 'queued'])
    expect(workers).toBe(2)
    queue.shutdown()
  })

  it('restarts a worker that never becomes ready', async () => {
    let attempts = 0
    const queue = createWorkerQueue<Message, Response>({
      createWorker: () => createTestWorker({ ready: ++attempts > 1 }),
      executionTimeout: 100,
      startupTimeout: 10,
      label: 'test',
    })

    await expect(enqueueValue(queue, 'recovered')).resolves.toBe('recovered')
    expect(attempts).toBe(2)
    queue.shutdown()
  })
})
