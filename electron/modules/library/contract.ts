// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const LIBRARY_PAGE = 'quickplay:library:page'
export const LIBRARY_PLAYLIST = 'quickplay:library:playlist'
export const LIBRARY_SETTINGS = 'quickplay:library:settings-read'
export const LIBRARY_SIDE_WRITE = 'quickplay:library:side-write'
export const LIBRARY_PROVIDER_WRITE = 'quickplay:library:provider-write'
export const LIBRARY_VIEW_WRITE = 'quickplay:library:view-write'
export const LIBRARY_TOGGLE = 'quickplay:library:toggle'
export const LIBRARY_HIDE = 'quickplay:library:hide'
export const LIBRARY_READY = 'quickplay:library:ready'
export const LIBRARY_SHOWN = 'quickplay:library:shown'
export const LIBRARY_HIDDEN = 'quickplay:library:hidden'
export const LIBRARY_STATE = 'quickplay:library:state'
