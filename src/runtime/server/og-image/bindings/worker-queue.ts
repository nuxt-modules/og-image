interface WorkerHandle {
  on: {
    (event: 'message', listener: (message: unknown) => void): WorkerHandle
    (event: 'error', listener: (error: Error) => void): WorkerHandle
    (event: 'exit', listener: (code: number) => void): WorkerHandle
  }
  postMessage: (message: unknown) => void
  removeAllListeners: () => WorkerHandle
  terminate: () => Promise<number>
  unref: () => void
}

interface QueueOptions {
  createWorker: () => WorkerHandle
  executionTimeout: number
  startupTimeout: number
  label: string
  maxAttempts?: number
}

type WorkerQueueEvent<TResponse>
  = { _tag: 'ready' }
    | { _tag: 'response', id: number, payload: TResponse }

interface Job<TMessage, TResponse> {
  id: number
  buildMessage: (context: { id: number, generation: number }) => TMessage
  resolve: (response: TResponse) => void
  reject: (error: Error) => void
  attempts: number
}

type ActiveState<TMessage, TResponse>
  = { _tag: 'idle' }
    | { _tag: 'waiting', job: Job<TMessage, TResponse> }
    | { _tag: 'running', job: Job<TMessage, TResponse>, timer: ReturnType<typeof setTimeout> }

interface StoppingWorker {
  _tag: 'stopping'
  worker: WorkerHandle
  error?: Error
}

type WorkerState
  = { _tag: 'stopped' }
    | StoppingWorker
    | { _tag: 'starting', generation: number, timer: ReturnType<typeof setTimeout>, worker: WorkerHandle }
    | { _tag: 'ready', generation: number, worker: WorkerHandle }

function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}

function parseWorkerEvent<TResponse>(message: unknown): WorkerQueueEvent<TResponse> | undefined {
  if (!message || typeof message !== 'object' || !('_tag' in message))
    return
  if (message._tag === 'ready')
    return { _tag: 'ready' }
  if (message._tag !== 'response' || !('id' in message) || typeof message.id !== 'number' || !('payload' in message))
    return
  return { _tag: 'response', id: message.id, payload: message.payload as TResponse }
}

export function parseWorkerTimeout(value: string | undefined, fallback = 30_000): number {
  const timeout = Number(value)
  return Number.isSafeInteger(timeout) && timeout > 0 ? timeout : fallback
}

export function createWorkerQueue<TMessage, TResponse>(options: QueueOptions) {
  const maxAttempts = options.maxAttempts ?? 2
  const queue: Array<Job<TMessage, TResponse>> = []
  let active: ActiveState<TMessage, TResponse> = { _tag: 'idle' }
  let workerState: WorkerState = { _tag: 'stopped' }
  let requestId = 0
  let workerGeneration = 0
  let stopped = false

  function stopWorker() {
    if (workerState._tag === 'stopped' || workerState._tag === 'stopping')
      return
    const state = workerState
    if (state._tag === 'starting')
      clearTimeout(state.timer)

    // Native renders can keep running until the worker exits. Keep its slot occupied.
    const stopping: StoppingWorker = { _tag: 'stopping', worker: state.worker }
    workerState = stopping
    const timer = setTimeout(() => {
      failTermination(new Error(`${options.label} worker termination timed out after ${options.startupTimeout}ms`))
    }, options.startupTimeout)
    timer.unref()

    function failTermination(error: Error) {
      if (workerState !== stopping)
        return
      clearTimeout(timer)
      stopping.error = error
      for (const job of queue.splice(0))
        job.reject(error)
    }

    function finishTermination() {
      if (workerState !== stopping)
        return
      clearTimeout(timer)
      state.worker.removeAllListeners()
      workerState = { _tag: 'stopped' }
      processQueue()
    }

    // A worker can still exit after termination fails or times out.
    state.worker.on('exit', finishTermination)
    void state.worker.terminate().then(finishTermination, error => failTermination(toError(error)))
    // Node's terminate() references the worker again.
    state.worker.unref()
  }

  function takeActive(): Job<TMessage, TResponse> | undefined {
    if (active._tag === 'idle')
      return
    const state = active
    active = { _tag: 'idle' }
    if (state._tag === 'running')
      clearTimeout(state.timer)
    return state.job
  }

  function continueQueue() {
    queueMicrotask(processQueue)
  }

  function failWorker(reason: unknown, failedWorker?: WorkerHandle) {
    if (failedWorker && (workerState._tag === 'stopped' || workerState._tag === 'stopping' || workerState.worker !== failedWorker))
      return
    stopWorker()
    const job = takeActive()
    if (job) {
      if (job.attempts < maxAttempts) {
        job.attempts++
        queue.unshift(job)
      }
      else {
        job.reject(toError(reason))
      }
    }
    continueQueue()
  }

  function startWorker() {
    let newWorker: WorkerHandle
    try {
      newWorker = options.createWorker()
    }
    catch (error) {
      failWorker(error)
      return
    }

    const generation = ++workerGeneration
    const timer = setTimeout(() => {
      failWorker(new Error(`${options.label} worker startup timed out after ${options.startupTimeout}ms`), newWorker)
    }, options.startupTimeout)
    timer.unref()
    workerState = { _tag: 'starting', generation, timer, worker: newWorker }

    newWorker.on('message', (value) => {
      if (workerState._tag === 'stopped' || workerState.worker !== newWorker)
        return
      const message = parseWorkerEvent<TResponse>(value)
      if (!message)
        return
      if (message._tag === 'ready') {
        if (workerState._tag !== 'starting')
          return
        clearTimeout(workerState.timer)
        workerState = { _tag: 'ready', generation, worker: newWorker }
        dispatchActive()
        return
      }
      if (active._tag !== 'running' || active.job.id !== message.id)
        return
      const job = takeActive()!
      job.resolve(message.payload)
      processQueue()
    })
    newWorker.on('error', error => failWorker(error, newWorker))
    newWorker.on('exit', code => failWorker(new Error(`${options.label} worker exited with code ${code}`), newWorker))
    newWorker.unref()
  }

  function dispatchActive() {
    if (active._tag !== 'waiting' || workerState._tag !== 'ready')
      return
    const job = active.job
    const state = workerState
    const timer = setTimeout(() => {
      if (active._tag !== 'running' || active.job !== job)
        return
      stopWorker()
      takeActive()!.reject(new Error(`${options.label} render timed out after ${options.executionTimeout}ms`))
      continueQueue()
    }, options.executionTimeout)
    timer.unref()
    active = { _tag: 'running', job, timer }

    try {
      state.worker.postMessage(job.buildMessage({ id: job.id, generation: state.generation }))
    }
    catch (error) {
      stopWorker()
      takeActive()!.reject(toError(error))
      continueQueue()
    }
  }

  function processQueue() {
    if (stopped || active._tag !== 'idle' || workerState._tag === 'stopping')
      return
    const job = queue.shift()
    if (!job)
      return
    active = { _tag: 'waiting', job }
    if (workerState._tag === 'stopped')
      startWorker()
    else if (workerState._tag === 'ready')
      dispatchActive()
  }

  function enqueue(buildMessage: Job<TMessage, TResponse>['buildMessage'], signal?: AbortSignal): Promise<TResponse> {
    if (stopped)
      return Promise.reject(new Error(`${options.label} worker queue is shut down`))
    if (signal?.aborted)
      return Promise.reject(toError(signal.reason))
    if (workerState._tag === 'stopping' && workerState.error)
      return Promise.reject(workerState.error)
    return new Promise((resolve, reject) => {
      const job: Job<TMessage, TResponse> = {
        id: ++requestId,
        buildMessage,
        resolve: (response) => {
          signal?.removeEventListener('abort', cancel)
          resolve(response)
        },
        reject: (error) => {
          signal?.removeEventListener('abort', cancel)
          reject(error)
        },
        attempts: 1,
      }
      function cancel() {
        if (active._tag !== 'idle' && active.job === job) {
          stopWorker()
          takeActive()
        }
        else {
          const index = queue.indexOf(job)
          if (index === -1)
            return
          queue.splice(index, 1)
        }
        job.reject(toError(signal!.reason))
        continueQueue()
      }
      signal?.addEventListener('abort', cancel, { once: true })
      queue.push(job)
      processQueue()
    })
  }

  function shutdown() {
    stopped = true
    stopWorker()
    const error = new Error(`${options.label} worker terminated`)
    takeActive()?.reject(error)
    for (const job of queue.splice(0))
      job.reject(error)
  }

  return { enqueue, shutdown }
}
