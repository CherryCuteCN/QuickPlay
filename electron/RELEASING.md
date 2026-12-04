# Publishing a stable QuickPlay desktop release

Set the version in the root `package.json` to the release version and merge that change. Tag the release commit and push the tag to GitHub. For example, from the commit with version `0.1.0`:

```sh
git tag v0.1.0
git push origin v0.1.0
```

The **Release desktop installers** workflow checks that the stable tag matches `package.json`, runs lint and tests, and packages the four platforms below. It uploads the installers, update manifests, and blockmaps to a single draft, then publishes it as the latest stable GitHub Release once every upload succeeds. Rerun failed jobs to resume after configuring a missing signing secret or after a transient failure.

The CI and release scripts are maintained in [`.github/scripts/`](../.github/scripts/).

## Signing secrets

By default, stable releases require signing credentials. Configure these repository secrets in GitHub Settings under **Secrets and variables → Actions → Secrets** before pushing a release tag.

| Secret | Value |
| --- | --- |
| `MAC_CSC_LINK` | Base64-encoded Developer ID Application certificate and private key exported as a `.p12` file |
| `MAC_CSC_KEY_PASSWORD` | Password for the macOS `.p12` file |
| `APPLE_ID` | Apple account used for notarization |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for that Apple account |
| `APPLE_TEAM_ID` | Apple Developer Team ID |
| `WIN_CSC_LINK` | Base64-encoded Windows Authenticode certificate and private key exported as a `.pfx` file |
| `WIN_CSC_KEY_PASSWORD` | Password for the Windows `.pfx` file |

Keep the same Apple Team and Windows publisher across releases so existing installations can update. The macOS runner uses Xcode 26 or later to compile the app icon.

## Releasing without signing certificates

To publish without signing certificates, set the repository variable `RELEASE_WITHOUT_SIGNING_CERTS` to `true` under **Settings → Secrets and variables → Actions → Variables**. The release workflow uses ad-hoc signing for the universal macOS app, skips Apple notarization, and omits Authenticode signing from the Windows installer. Gatekeeper and SmartScreen may warn or block installation. macOS users must install these updates manually. Use the default signing mode to preserve automatic updates for existing signed installations.

Remove the variable to restore the default signing mode.

## Local packaging

Run each packaging command on its target operating system. For signed macOS builds, set the macOS certificate values as `CSC_LINK` and `CSC_KEY_PASSWORD` and provide the Apple notarization values listed above. For signed Windows builds, use the Windows variables shown in the table.

| Platform | Packaging command | GitHub Release assets |
| --- | --- | --- |
| macOS (Apple Silicon and Intel) | `pnpm electron:pack --mac --universal --publish never -c.forceCodeSigning=true` | DMG, ZIP, `latest-mac.yml` |
| Windows x64 (also runs on Windows ARM64 with x64 emulation) | `pnpm electron:pack --win --x64 --publish never -c.forceCodeSigning=true` | NSIS installer, `latest.yml` |
| Linux x64 | `pnpm electron:pack --linux AppImage --x64 --publish never` | `QuickPlay-<version>-linux-x86_64.AppImage`, `latest-linux.yml` |
| Linux ARM64 | `pnpm electron:pack --linux AppImage --arm64 --publish never` | `QuickPlay-<version>-linux-arm64.AppImage`, `latest-linux-arm64.yml` |

The app uses the update manifest associated with the stable release tag. The manifest version must match the version in the root `package.json`. On Linux, both the AppImage and its containing directory must be writable for in-app updates.

## Mainland China mirror

The packaging configuration includes GH-Proxy. After you upload an installer to GitHub Releases, GH-Proxy serves the same asset using its original download URL. An example mirror URL is `https://gh-proxy.org/https://github.com/CherryCuteCN/QuickPlay/releases/download/v0.1.0/QuickPlay-0.1.0-Setup.exe`. [GH-Proxy documentation](https://gh-proxy.com/docs/github-accelerator)

Users can enable faster downloads in mainland China from the About page. The app resolves the GitHub `/releases/latest` link to find the stable tag and reads the SHA-512 checksums from that release's official update manifest. If the mirror download fails or the checksum does not match, the app falls back to GitHub. Before publishing, you can test the latest release link, update manifests, and mirror downloads from a network in mainland China.
