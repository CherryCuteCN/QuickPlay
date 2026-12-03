const STARTUP_TIMEOUT = 12_000
const HEARTBEAT_TIMEOUT = 6_000

export function watchPluginHealth(onTimeout: () => void) {
  let received = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  function arm(): void {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (stopped)
        return
      stopped = true
      onTimeout()
    }, received ? HEARTBEAT_TIMEOUT : STARTUP_TIMEOUT)
  }

  arm()
  return {
    pulse() {
      if (stopped)
        return
      received = true
      arm()
    },
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
}
