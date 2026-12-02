/**
 * The settings window's short success / failure reports.
 *
 * A settings action is usually confirmed by the row it touches — a font lands in
 * the list, the plan date changes — so the notification is not there to *explain*
 * what happened, only to confirm that the press landed or to say that it did not.
 * Keeping that shape in one place is what stops every page from inventing its own
 * icon, colour, and timer for the same message.
 *
 * A confirmation leaves on its own after a couple of seconds; a failure stays
 * long enough to be read, and keeps its close button, because the reader may need
 * to decide what to do about it.
 */

export interface NoticeOptions {
  /** A second line naming what changed, e.g. the font file's name. */
  description?: string
}

const CONFIRM_MS = 2600
const FAILURE_MS = 4200

/**
 * The card itself.
 *
 * Nuxt UI's toast paints `bg-default`, which this window leaves transparent so the
 * native glass shows through — a toast would then be a floating shadow with no
 * body. These classes override it in the same layer, so `tailwind-merge` drops the
 * original instead of leaving two backgrounds to fight over specificity, and the
 * result matches the sign-in dialog's card rather than inventing a second surface.
 */
const SURFACE = [
  'rounded-[14px]',
  'bg-[rgb(255_255_255/0.92)]',
  'ring-1 ring-[rgb(15_15_25/0.10)]',
  'shadow-[0_18px_44px_rgb(0_0_0/0.16)]',
  'dark:bg-[rgb(22_24_32/0.94)]',
  'dark:ring-[rgb(255_255_255/0.14)]',
  'dark:shadow-[0_18px_44px_rgb(0_0_0/0.40)]',
].join(' ')

const SURFACE_UI = { root: SURFACE }

export function useNoticeToast() {
  const toast = useToast()

  function success(title: string, options: NoticeOptions = {}): void {
    toast.add({
      title,
      description: options.description,
      icon: 'i-lucide-circle-check',
      color: 'success',
      duration: CONFIRM_MS,
      // A confirmation has nothing to read after the fact, so the dismiss button
      // would only be one more thing to notice on the way out.
      close: false,
      ui: SURFACE_UI,
    })
  }

  function failure(title: string, options: NoticeOptions = {}): void {
    toast.add({
      title,
      description: options.description,
      icon: 'i-lucide-circle-x',
      color: 'error',
      duration: FAILURE_MS,
      ui: SURFACE_UI,
    })
  }

  return { success, failure }
}
