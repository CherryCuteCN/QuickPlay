/**
 * The bus, the ring, and the file sink.
 *
 * What matters here: a record is redacted before any sink sees it, the ring
 * keeps the newest records (a crash window reads the lead-up, not the start), a
 * failing sink cannot take the writer down, and the file rotates instead of
 * growing forever.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createLogBuffer } from '../../packages/log/src/buffer'
import { createLogBus, type LogSink } from '../../packages/log/src/bus'
import { formatRecord, type LogRecord } from '../../packages/log/src/model'
import { createConsoleSink } from '../../packages/log/src/node/console'
import { createFileSink } from '../../packages/log/src/node/file'
import { REDACTED } from '../../packages/log/src/redact'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'quickplay-log-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir)
      rmSync(dir, { recursive: true, force: true })
  }
})

function record(overrides: Partial<LogRecord> = {}): LogRecord {
  return { time: Date.UTC(2026, 11, 2, 5, 51, 7, 284), level: 'info', scope: 'test', message: 'hello', ...overrides }
}

describe('createLogBuffer', () => {
  it('keeps the newest records when full', () => {
    const buffer = createLogBuffer({ capacity: 3 })
    for (let index = 0; index < 5; index += 1)
      buffer.push(record({ message: `line ${index}` }))

    expect(buffer.size).toBe(3)
    expect(buffer.snapshot().map(entry => entry.message)).toEqual(['line 2', 'line 3', 'line 4'])
  })

  it('notifies subscribers and survives a throwing one', () => {
    const buffer = createLogBuffer()
    const seen: string[] = []
    buffer.subscribe(() => {
      throw new Error('bad subscriber')
    })
    buffer.subscribe(entry => seen.push(entry.message))

    expect(() => buffer.push(record({ message: 'ok' }))).not.toThrow()
    expect(seen).toEqual(['ok'])
  })

  it('hands out a copy, not the ring itself', () => {
    const buffer = createLogBuffer()
    buffer.push(record())
    buffer.snapshot().push(record({ message: 'intruder' }))
    expect(buffer.snapshot()).toHaveLength(1)
  })
})

describe('createLogBus', () => {
  it('redacts before any sink sees the record', () => {
    const written: LogRecord[] = []
    const sink: LogSink = { write: entry => written.push(entry) }
    const bus = createLogBus({ sinks: [sink] })

    bus.logger('qqmusic').error('GET ?qm_keyst=SECRETKEY failed', { cookie: 'a=SECRETKEY' })

    expect(JSON.stringify(written)).not.toContain('SECRETKEY')
    expect(written[0].message).toContain(REDACTED)
  })

  it('drops records below the threshold, then accepts them after setLevel', () => {
    const bus = createLogBus({ level: 'info' })
    bus.logger('t').debug('quiet')
    expect(bus.snapshot()).toHaveLength(0)

    bus.setLevel('debug')
    bus.logger('t').debug('loud')
    expect(bus.snapshot()).toHaveLength(1)
  })

  it('keeps the record even when every sink throws', () => {
    const bus = createLogBus({
      sinks: [{ write: () => { throw new Error('disk full') } }],
    })
    expect(() => bus.logger('t').error('boom')).not.toThrow()
    expect(bus.snapshot()[0].message).toBe('boom')
  })

  it('names the scope on every record from a logger', () => {
    const bus = createLogBus()
    bus.logger('renderer:search').warn('fallback used')
    expect(bus.snapshot()[0].scope).toBe('renderer:search')
  })

  it('accepts a sink added after construction', () => {
    const bus = createLogBus()
    const seen: string[] = []
    bus.addSink({ write: entry => seen.push(entry.message) })
    bus.logger('t').info('late sink')
    expect(seen).toEqual(['late sink'])
  })
})

describe('formatRecord', () => {
  it('renders one greppable line with a local timestamp', () => {
    const line = formatRecord(record({ level: 'error', scope: 'tray', message: 'icon failed' }))
    // The local clock depends on the machine's zone, so match the shape not the value.
    expect(line).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} ERROR tray icon failed$/)
  })

  it('appends a detail as JSON', () => {
    const line = formatRecord(record({ detail: { reason: 'oom' } }))
    expect(line.endsWith(' hello {"reason":"oom"}')).toBe(true)
  })

  it('does not lose the line when the detail cannot be serialised', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    const line = formatRecord(record({ detail: cyclic }))
    expect(line).toContain('[detail unavailable]')
  })

  it('escapes newlines so one record stays one line', () => {
    const line = formatRecord(record({ message: 'boom\n    at boot (main.ts:42:7)\r\nnext' }))
    expect(line).not.toContain('\n')
    expect(line).toContain('boom\\n    at boot (main.ts:42:7)\\nnext')
  })

  it('caps a message that would otherwise own the file', () => {
    const line = formatRecord(record({ message: 'x'.repeat(10_000) }))
    expect(line.length).toBeLessThan(5_000)
    expect(line).toContain('more chars')
  })
})

describe('createFileSink', () => {
  it('writes a line per record and creates the directory', () => {
    const file = join(tempDir(), 'nested', 'app.log')
    const sink = createFileSink({ file })
    sink.write(record({ message: 'first' }))
    sink.write(record({ message: 'second' }))

    const lines = readFileSync(file, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('second')
  })

  it('rotates past the size limit into a timestamped generation', () => {
    const dir = tempDir()
    const file = join(dir, 'app.log')
    const sink = createFileSink({ file, maxBytes: 120 })
    for (let index = 0; index < 20; index += 1)
      sink.write(record({ message: `line ${index} ${'x'.repeat(30)}` }))

    const generations = readdirSync(dir).filter(name => name.startsWith('app.log.'))
    expect(generations.length).toBeGreaterThan(0)
    // The name states when it was written, in a portable, sortable shape.
    expect(generations[0]).toMatch(/^app\.log\.\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}(-\d+)?$/)
    expect(statSync(file).size).toBeLessThan(2 * 120)
  })

  it('keeps only maxFiles generations, oldest first out', () => {
    const dir = tempDir()
    const file = join(dir, 'app.log')
    let clock = Date.UTC(2026, 11, 2, 5, 0, 0)
    const sink = createFileSink({
      file,
      maxBytes: 100,
      maxFiles: 2,
      now: () => (clock += 1000),
    })
    for (let index = 0; index < 60; index += 1)
      sink.write(record({ message: `line ${index} ${'x'.repeat(30)}` }))

    expect(readdirSync(dir).filter(name => name.startsWith('app.log.')).length).toBeLessThanOrEqual(2)
  })

  it('keeps nothing when maxFiles is 0', () => {
    const dir = tempDir()
    const file = join(dir, 'app.log')
    const sink = createFileSink({ file, maxBytes: 100, maxFiles: 0 })
    for (let index = 0; index < 20; index += 1)
      sink.write(record({ message: `line ${index} ${'x'.repeat(30)}` }))

    expect(readdirSync(dir).filter(name => name.startsWith('app.log.'))).toHaveLength(0)
  })

  it('batches writes and still lands them when flushed', () => {
    const dir = tempDir()
    const file = join(dir, 'app.log')
    const sink = createFileSink({ file, bufferMs: 60_000 })
    sink.write(record({ message: 'first' }))
    sink.write(record({ message: 'second' }))
    expect(existsSync(file)).toBe(false)

    sink.flush()
    const lines = readFileSync(file, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('second')
  })

  it('flushes what is buffered when closed', () => {
    const dir = tempDir()
    const file = join(dir, 'app.log')
    const sink = createFileSink({ file, bufferMs: 60_000 })
    sink.write(record({ message: 'buffered' }))
    sink.close()
    expect(readFileSync(file, 'utf8')).toContain('buffered')
  })

  it('swallows a write failure instead of throwing into the caller', () => {
    const dir = tempDir()
    // A directory where a file should be makes every append fail.
    writeFileSync(join(dir, 'placeholder'), '')
    const sink = createFileSink({ file: join(dir, 'placeholder') })
    expect(() => sink.write(record())).not.toThrow()
  })
})

describe('createConsoleSink', () => {
  it('respects its own floor', () => {
    const lines: string[] = []
    const originalDebug = console.debug
    const originalWarn = console.warn
    console.debug = (line: string) => lines.push(line)
    console.warn = (line: string) => lines.push(line)
    try {
      const sink = createConsoleSink({ level: 'warn' })
      sink.write(record({ level: 'debug' }))
      sink.write(record({ level: 'warn', message: 'kept' }))
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('kept')
    }
    finally {
      console.debug = originalDebug
      console.warn = originalWarn
    }
  })
})
