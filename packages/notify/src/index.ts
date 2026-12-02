/**
 * Public surface of the notification package.
 *
 * One job: turn a stream of playback snapshots into at most one "now playing"
 * banner per song. The package stays host-free — it decides *what* to say and
 * *when*, and the Electron main process decides how the OS says it.
 *
 * Two entry points cover both kinds of caller:
 *
 * - {@link createNoticePlanner} for a long-lived listener that sees every
 *   snapshot (the main process).
 * - {@link noticeFor} for a one-off question — "does this transition announce
 *   anything?" — which is also what the tests read.
 */

export type { NoticePlanner, NoticeStatus, NoticeTrack, NowPlayingInput, NowPlayingNotice } from './planner'
export { createNoticePlanner, noticeFor } from './planner'
export { isPermissionDenial } from './error'
