export const ONBOARDING_PATH = '/onboarding'
export const ONBOARDING_READY = 'onboarding:ready'
export const ONBOARDING_REVEAL = 'onboarding:reveal'
export const ONBOARDING_FINISH = 'onboarding:finish'

export interface OnboardingBridge {
  ready: () => Promise<{ languages: string[] }>
  reveal: (animated: boolean) => Promise<void>
  finish: () => Promise<void>
}
