import electronUpdater from 'electron-updater'
import type { AppUpdater } from 'electron-updater'
import { GenericProvider } from 'electron-updater/out/providers/GenericProvider.js'
import { releaseAssetBase, updateAssetUrl, type StableRelease } from './release.js'

export function desktopUpdater(): AppUpdater | null {
  const supported = process.platform === 'darwin'
    || (process.platform === 'win32' && process.arch === 'x64')
    || (process.platform === 'linux' && Boolean(process.env.APPIMAGE))
  if (!supported)
    return null

  const updater = electronUpdater.autoUpdater
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = true
  updater.allowPrerelease = false
  updater.allowDowngrade = false
  updater.disableWebInstaller = true
  return updater
}

export function useReleaseFeed(updater: AppUpdater, release: StableRelease, downloadMirror: () => URL | undefined): void {
  const officialBase = releaseAssetBase(release.tag)
  const extension = process.platform === 'darwin' ? '.zip' : process.platform === 'win32' ? '.exe' : '.AppImage'

  class ReleaseProvider extends GenericProvider {
    constructor(_config: unknown, appUpdater: AppUpdater, runtime: ConstructorParameters<typeof GenericProvider>[2]) {
      super({ provider: 'generic', url: officialBase.href }, appUpdater, { ...runtime, isUseMultipleRangeRequest: false })
    }

    override async getLatestVersion() {
      if (!release.assets.has(`${this.getDefaultChannelName()}.yml`))
        throw new Error('The release is missing the update manifest for this platform')
      const info = await super.getLatestVersion()
      if (info.version !== release.version)
        throw new Error('The update manifest does not match the official release version')
      return info
    }

    override resolveFiles(info: Awaited<ReturnType<GenericProvider['getLatestVersion']>>) {
      const files = super.resolveFiles(info).filter(file => file.url.pathname.endsWith(extension))
      if (!files.length || ('packages' in info && info.packages != null))
        throw new Error('The release is missing a supported standalone update package')

      const mirror = downloadMirror()
      return files.map(file => ({
        ...file,
        url: updateAssetUrl(file.url, file.info.sha512, release, mirror),
      }))
    }
  }

  updater.setFeedURL({ provider: 'custom', updateProvider: ReleaseProvider })
}
