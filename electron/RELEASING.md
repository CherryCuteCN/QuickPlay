# 发布 QuickPlay 桌面正式版

将根目录 `package.json` 的版本设为本次发布版本，例如 `0.1.0`，并从同一提交创建 `v0.1.0` 标签。在 macOS、Windows 和 Linux 上分别执行对应的打包命令。

| 平台 | 打包命令 | GitHub Release 附件 |
| --- | --- | --- |
| macOS（Apple Silicon 和 Intel） | `pnpm electron:pack --mac --universal --publish never -c.forceCodeSigning=true` | DMG、ZIP、`latest-mac.yml` |
| Windows x64（也可在支持 x64 模拟的 Windows ARM64 上运行） | `pnpm electron:pack --win --x64 --publish never -c.forceCodeSigning=true` | NSIS 安装程序、`latest.yml` |
| Linux x64 | `pnpm electron:pack --linux AppImage --x64 --publish never` | AppImage、`latest-linux.yml` |
| Linux ARM64 | `pnpm electron:pack --linux AppImage --arm64 --publish never` | AppImage、`latest-linux-arm64.yml` |

macOS 打包需要 Xcode 26 或更新版本来编译 Dock 图标的外观资源。macOS 的更新包须使用与已安装版本相同 Apple Team 的 Developer ID Application 签名。面向用户分发时配置 Apple 公证凭据。Windows 发布时配置 Authenticode 签名，后续版本沿用同一发布者。Linux AppImage 的文件及其所在目录须可写。

在同一个 GitHub Release 草稿上传对应平台的上述附件。保留 electron-builder 生成的文件名和内容，附件齐全后发布为正式版并标记为最新发行版。应用使用正式标签对应的更新清单，版本号必须与根目录 `package.json` 一致。

## 中国内地镜像

打包配置已内置 GH-Proxy。发布方把安装包上传到 GitHub Releases 后，GH-Proxy 会按原下载地址代理同一份附件。例如 `https://gh-proxy.org/https://github.com/CherryCuteCN/QuickPlay/releases/download/v0.1.0/QuickPlay-0.1.0-Setup.exe`。[GH-Proxy 使用文档](https://gh-proxy.com/docs/github-accelerator)

用户可以在「关于」页开启中国内地下载加速。版本检查和 SHA-512 校验值来自 GitHub 官方渠道。镜像下载失败或校验不通过时，应用会回退到 GitHub。发布前可从内地网络测试官方版本接口、更新清单和镜像下载。
