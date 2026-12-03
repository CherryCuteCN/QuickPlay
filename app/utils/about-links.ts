export const repository = 'https://github.com/CherryCuteCN/QuickPlay'

export const aboutLinks = [
  { id: 'source', icon: 'i-lucide-github', to: repository },
  { id: 'releases', icon: 'i-lucide-tag', to: `${repository}/releases` },
  { id: 'issues', icon: 'i-lucide-message-square', to: `${repository}/issues` },
] as const

export const aboutExternalLinkIcon = 'i-lucide-external-link'
