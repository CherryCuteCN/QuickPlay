import type { TransitionProps } from 'vue'
import gsap from 'gsap'

const settingsRoutes = [
  '/settings/appearance',
  '/settings/providers',
  '/settings/about',
]

// Shared by the page slide and the sidebar pill so they finish together.
export const settingsMotion = {
  duration: 0.4,
  ease: 'power3.inOut',
} as const

export function motionReduced(): boolean {
  return import.meta.client
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Positive means the next page sits lower in the sidebar.
export function settingsDirection(from: string, to: string): number {
  const previous = settingsRoutes.indexOf(from)
  const next = settingsRoutes.indexOf(to)
  if (previous < 0 || next < 0 || previous === next)
    return 1
  return next > previous ? 1 : -1
}

function finishOnce(done: () => void): () => void {
  let settled = false
  return () => {
    if (settled)
      return
    settled = true
    done()
  }
}

function clearMotion(el: Element) {
  gsap.killTweensOf(el)
  gsap.set(el, {
    clearProps: 'opacity,visibility,transform,position,zIndex,top,left,right,pointerEvents',
  })
  if (el instanceof HTMLElement) {
    el.removeAttribute('inert')
    el.removeAttribute('aria-hidden')
  }
}

function slideDistance(el: HTMLElement): number {
  return el.parentElement?.clientHeight || el.offsetHeight
}

// Nuxt merges this with the default page transition through defu, and defu
// drops `undefined`. `mode: 'default'` keeps both pages on screen so they can
// slide as one piece — omit it and Nuxt's `out-in` leaves a blank gap.
export function createSettingsTransition(direction: () => number): TransitionProps {
  return {
    name: 'qp-settings',
    css: false,
    mode: 'default',
    onBeforeEnter(el) {
      if (motionReduced())
        return
      gsap.set(el, { autoAlpha: 0 })
    },
    onEnter(el, done) {
      const finish = finishOnce(() => {
        if (el instanceof HTMLElement)
          el.removeAttribute('inert')
        done()
      })
      if (!(el instanceof HTMLElement) || motionReduced()) {
        clearMotion(el)
        finish()
        return
      }
      const distance = slideDistance(el)
      el.setAttribute('inert', '')
      gsap.set(el, { autoAlpha: 1, y: distance * direction(), force3D: false })
      gsap.to(el, {
        y: 0,
        duration: settingsMotion.duration,
        ease: settingsMotion.ease,
        overwrite: 'auto',
        force3D: false,
        clearProps: 'transform,opacity,visibility,pointerEvents',
        onComplete: finish,
        onInterrupt: finish,
      })
    },
    onEnterCancelled(el) {
      gsap.killTweensOf(el)
    },
    onLeave(el, done) {
      const finish = finishOnce(done)
      if (!(el instanceof HTMLElement) || motionReduced()) {
        finish()
        return
      }
      el.setAttribute('inert', '')
      el.setAttribute('aria-hidden', 'true')
      gsap.killTweensOf(el)
      gsap.set(el, { pointerEvents: 'none', force3D: false })
      gsap.to(el, {
        y: -slideDistance(el) * direction(),
        duration: settingsMotion.duration,
        ease: settingsMotion.ease,
        overwrite: 'auto',
        force3D: false,
        onComplete: finish,
        onInterrupt: finish,
      })
    },
    onLeaveCancelled(el) {
      clearMotion(el)
    },
  }
}
