import type { TransitionProps } from 'vue'
import gsap from 'gsap'

const settingsRoutes = [
  '/settings/appearance',
  '/settings/providers',
  '/settings/about',
]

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

// Nuxt merges this with the default page transition through defu, and defu
// drops `undefined`. `mode: 'default'` is what keeps both pages mounted for
// the crossfade — omit it and Nuxt's `out-in` leaves a blank gap.
export function createSettingsTransition(direction: () => number): TransitionProps {
  return {
    name: 'qp-settings',
    css: false,
    mode: 'default',
    onBeforeEnter(el) {
      if (motionReduced())
        return
      gsap.set(el, { autoAlpha: 0, y: 12 * direction() })
    },
    onEnter(el, done) {
      const finish = finishOnce(done)
      if (motionReduced()) {
        clearMotion(el)
        finish()
        return
      }
      gsap.to(el, {
        autoAlpha: 1,
        y: 0,
        duration: 0.38,
        ease: 'power3.out',
        overwrite: 'auto',
        clearProps: 'opacity,visibility,transform',
        onComplete: finish,
        onInterrupt: finish,
      })
    },
    onEnterCancelled(el) {
      // Leave the in-between opacity in place. The leave tween continues from it.
      gsap.killTweensOf(el)
    },
    onLeave(el, done) {
      const finish = finishOnce(done)
      if (motionReduced()) {
        finish()
        return
      }
      const travel = direction()
      gsap.killTweensOf(el)
      if (el instanceof HTMLElement) {
        el.setAttribute('inert', '')
        el.setAttribute('aria-hidden', 'true')
      }
      // Pull the outgoing page out of flow so the incoming one can sit in the
      // same column and the two can crossfade.
      gsap.set(el, {
        position: 'absolute',
        zIndex: 1,
        top: 0,
        left: 0,
        right: 0,
        pointerEvents: 'none',
      })
      gsap.to(el, {
        autoAlpha: 0,
        y: -8 * travel,
        duration: 0.22,
        ease: 'power2.in',
        onComplete: finish,
        onInterrupt: finish,
      })
    },
    onLeaveCancelled(el) {
      clearMotion(el)
    },
  }
}
