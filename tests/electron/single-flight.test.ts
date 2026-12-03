/**
 * Sharing one in-flight lookup between concurrent callers.
 *
 * The scenario this exists for is ordinary: the settings sidebar swaps one page
 * for another, so clicking through it mounts each page and fires a refresh for
 * the same account. Without sharing, every click is a full pair of upstream
 * requests, and — because two responses can land out of order — an older answer
 * can paint over a newer one.
 *
 * It is deliberately not a cache. A caller arriving after the flight finished
 * must start a new lookup, because the settings row exists precisely to ask
 * "what is true right now".
 */

import { describe, expect, it } from 'vitest'
import { createSingleFlight } from '../../electron/modules/providers/qqmusic/single-flight'

/** A task whose completion the test controls. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createSingleFlight', () => {
  it('runs the task once for callers that arrive together', async () => {
    const flight = createSingleFlight<string>()
    const gate = deferred<string>()
    let calls = 0
    const task = () => {
      calls += 1
      return gate.promise
    }

    const first = flight.run(task)
    const second = flight.run(task)
    const third = flight.run(task)

    gate.resolve('answer')

    // All three observe the same outcome…
    await expect(Promise.all([first, second, third])).resolves.toEqual(['answer', 'answer', 'answer'])
    // …from a single run.
    expect(calls).toBe(1)
  })

  it('starts a new lookup once the previous one settled', async () => {
    // The point of not caching: a listener pressing refresh twice must actually
    // ask upstream twice.
    const flight = createSingleFlight<number>()
    let calls = 0
    const task = async () => {
      calls += 1
      return calls
    }

    await expect(flight.run(task)).resolves.toBe(1)
    await expect(flight.run(task)).resolves.toBe(2)
    expect(calls).toBe(2)
  })

  it('shares a rejection, then allows a retry', async () => {
    // A failed lookup must not pin later callers to the same failure.
    const flight = createSingleFlight<string>()
    const gate = deferred<string>()
    const failing = () => gate.promise

    const first = flight.run(failing)
    const joined = flight.run(failing)
    gate.reject(new Error('upstream down'))

    await expect(first).rejects.toThrow('upstream down')
    await expect(joined).rejects.toThrow('upstream down')
    await expect(flight.run(async () => 'recovered')).resolves.toBe('recovered')
  })

  it('reports whether a lookup is running', async () => {
    const flight = createSingleFlight<string>()
    const gate = deferred<string>()

    expect(flight.busy).toBe(false)
    const running = flight.run(() => gate.promise)
    expect(flight.busy).toBe(true)

    gate.resolve('done')
    await running
    expect(flight.busy).toBe(false)
  })

  it('forgets the in-flight task on reset, so the next caller starts over', async () => {
    // Signing out: the result still in flight describes the account that just
    // left, so nobody new may join it.
    const flight = createSingleFlight<string>()
    const stale = deferred<string>()
    let calls = 0

    const old = flight.run(() => {
      calls += 1
      return stale.promise
    })
    flight.reset()
    const fresh = flight.run(async () => {
      calls += 1
      return 'new account'
    })

    await expect(fresh).resolves.toBe('new account')
    stale.resolve('old account')
    // The caller that was already waiting still receives its own answer.
    await expect(old).resolves.toBe('old account')
    expect(calls).toBe(2)
  })

  it('keeps the replacement flight active when a forgotten flight settles first', async () => {
    const flight = createSingleFlight<string>()
    const stale = deferred<string>()
    const fresh = deferred<string>()
    const previousRun = flight.run(() => stale.promise)
    flight.reset()
    const currentRun = flight.run(() => fresh.promise)

    stale.resolve('old account')
    await previousRun
    expect(flight.run(async () => 'unexpected lookup')).toBe(currentRun)
    fresh.resolve('new account')
    await expect(currentRun).resolves.toBe('new account')
  })
})
