<p align="center">
  <img src="brand/readme-hero.webp" alt="戴耳机的兔子和QuickPlay播放器">
</p>

<h1 align="center">QuickPlay</h1>

<p align="center">
  <a href="README.md">English</a>
  · <strong>简体中文</strong>
</p>

<p align="center">
  QuickPlay 是一款开源桌面音乐播放器。<br>
  内置QQ音乐和网易云音乐，用桌面小窗控制播放，悬浮歌词随歌曲进度同步显示。
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><img src="https://img.shields.io/github/v/release/CherryCuteCN/QuickPlay?label=Release&amp;logo=github&amp;style=flat-square" alt="QuickPlay最新版"></a>
  <a href=".github/workflows/verify.yml"><img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&amp;logoColor=white&amp;style=flat-square" alt="Node.js 24"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/pnpm-12.16.1-F69220?logo=pnpm&amp;logoColor=white&amp;style=flat-square" alt="pnpm 12.16.1"></a>
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><strong>下载 QuickPlay</strong></a>
  · <a href="#快速上手">快速上手</a>
  · <a href="#插件">插件</a>
  · <a href="#开发">开发</a>
  · <a href="#赞助">赞助</a>
</p>

## 下载与安装

在 GitHub Releases 中选择与系统和处理器架构对应的安装包。 [QuickPlay 发行版](https://github.com/CherryCuteCN/QuickPlay/releases)

| 平台 | 架构 | 安装包文件名 | 系统入口与控制 |
| --- | --- | --- | --- |
| macOS | 通用版（Apple 芯片与 Intel 处理器） | `QuickPlay-<version>-mac-universal.dmg` | 菜单栏 |
| Windows | x64，ARM 设备可通过 x64 模拟运行 | `QuickPlay-<version>-Setup.exe` | 系统托盘 |
| Linux | x64 或 ARM64 | `QuickPlay-<version>-linux-x86_64.AppImage` 或 `QuickPlay-<version>-linux-arm64.AppImage` | 在支持的桌面环境中显示托盘图标，通过 MPRIS 接入系统媒体控制 |

- macOS 打开 DMG，将 QuickPlay 拖入「应用程序」文件夹。
- Windows 运行安装程序，按提示完成安装。
- Linux 在文件属性中允许执行 AppImage，或用 `chmod +x` 添加执行权限，然后打开文件。

在**设置 → 关于 → 软件更新**中检查最新正式版。如果当前构建提供**中国内地下载镜像**选项，可在同一页面开启，加快更新下载。QuickPlay会用官方发行版的校验值验证镜像文件，下载或校验失败时会自动改用 GitHub。

## 快速上手

1. 从菜单栏或系统托盘打开**搜索**，在**音乐平台**菜单中选择 **QQ 音乐**或**网易云音乐**，查找歌曲、歌手和歌单。
2. 选择歌曲开始播放，在桌面播放胶囊中管理队列、调整音量。
3. 想查看喜欢的歌曲和歌单，在**设置 → 音乐平台**中用对应的手机 App 扫码登录，再打开**音乐库**并切换到同一平台。

歌曲能否播放、支持哪些音质，取决于所选平台、歌曲和账号权限。 [音乐提供商指南](docs/zh/guide/providers.md)

也可以用默认快捷键打开搜索，macOS 为 **⌘⇧Space**，Windows 和 Linux 为 **Ctrl+Shift+Space**。当前生效的按键可在**设置 → 快捷键**中查看或修改。

## 功能

| 功能 | 说明 |
| --- | --- |
| 播放胶囊 | 在小窗里管理播放队列、调音量、切换播放模式。小窗配色随歌曲封面变化，有副歌标记时可以直接跳到副歌。 |
| 搜索与音乐库 | 查看歌手、专辑和歌单详情。音乐库里可以翻看本机播放记录和账号收藏，面板可以贴在屏幕左边或右边。 |
| 悬浮歌词 | 歌词跟随播放进度。歌曲提供翻译或读音时，可分别开关显示。支持换字体、调字号，锁定后仍可点击歌词下方的窗口。 |
| 音质 | 默认自动选择可用的最高音质，也可在**设置 → 音质**中指定首选档位。播放胶囊会显示实际播放音质、可用档位和已知的会员要求。 |
| 桌面体验 | 自定义全局快捷键、切换主题，界面支持简体中文和英文。 |

## 插件

插件可以接入新的音乐服务、添加声明式面板，或用 Vue、React、Svelte 和原生 DOM 构建自定义界面。

在**设置 → 插件 → 安装插件**中选择 `.quickplay-plugin.json` 文件。新安装的插件默认停用，可在设置页查看权限后启用。

接口和打包方式见 [插件开发指南](docs/zh/plugins/index.md)，示例源码见 [`examples/plugins/`](examples/plugins/)。

## 开发

参与QuickPlay项目时，请遵守[贡献者行为守则（英文）](CODE_OF_CONDUCT.md)。

### 安装依赖

开发环境使用Node.js 24和pnpm 12.16.1。请在仓库根目录确认版本并安装依赖。 [pnpm 版本配置](package.json)

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
```

安装时会按仓库的锁文件解析依赖，并生成界面代码所需的Nuxt类型。

### 在本地运行桌面应用

在**终端 1**启动Nuxt，保持这个终端运行。Electron会从 `http://localhost:3000` 加载界面，因此请先确认3000端口空闲。

```sh
pnpm dev
```

等Nuxt启动完成，再打开**终端 2**。下面的命令会编译Electron主进程和预加载脚本，然后打开QuickPlay。

```sh
pnpm electron:dev
```

修改 `app/` 下的文件时，界面会自动更新。如果改了Electron主进程或预加载脚本，先退出QuickPlay，再运行 `pnpm electron:dev` 重新编译和启动。

### 代码检查和测试

```sh
pnpm lint
pnpm test
```

`pnpm lint` 用Oxlint和TypeScript检查界面、Electron、工作区各个包和测试代码。`pnpm test` 在Node.js中执行全部Vitest测试。

`pnpm test:watch` 会在文件改动后自动重跑测试。要单独运行某个测试文件，可以这样指定路径。

```sh
pnpm test tests/player/queue.test.ts
```

### 构建安装包

```sh
pnpm electron:pack --publish never
```

这条命令会生成图标和静态页面、编译Electron，并在 `release/` 下生成当前系统的安装包。`--publish never` 将产物保留在本地。各架构的打包参数和签名要求见 [发布指南](electron/RELEASING.md)。

### 项目结构

| 目录 | 内容 |
| --- | --- |
| [`app/`](app/) 和 [`i18n/`](i18n/) | 播放器、搜索、音乐库、歌词、设置及界面翻译 |
| [`electron/`](electron/) 和 [`shared/`](shared/) | 桌面集成、本机播放记录和进程间通信接口 |
| [`packages/player`](packages/player/) | 播放引擎、队列和音频流的加载、缓冲与预加载 |
| [`packages/providers/`](packages/providers/) | 共享的音乐平台接口、清单注册表和桌面桥接协议 |
| [`sources/`](sources/) | 内置QQ音乐与网易云音乐的适配器，负责登录、搜索、音乐库、歌词和音频流 |
| [`packages/lyrics`](packages/lyrics/) | 歌词分段及播放时间同步 |
| [`packages/plugins`](packages/plugins/) | 插件接口、描述文件校验和运行环境 |
| [`packages/notify`](packages/notify/)、[`packages/log`](packages/log/) 和 [`packages/updater`](packages/updater/) | 播放通知、诊断日志及脱敏、应用更新 |
| [`docs/`](docs/) | 使用指南、插件文档与开发说明 |

## 反馈与贡献

反馈故障时，请附上 QuickPlay 版本、操作系统和架构、复现步骤及预期表现。遇到播放问题时，可以一并注明音乐提供商和相关歌曲。 [GitHub 问题模板](https://github.com/CherryCuteCN/QuickPlay/issues/new/choose)

提交 PR 前，请运行 `pnpm lint` 和 `pnpm test`。涉及界面改动时，请附上截图或短录屏。 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md)

## 赞助

如果你想支持 QuickPlay 的开发，欢迎[在爱发电赞助](https://ifdian.net/a/dongguacute)。

## 致谢

- 桌面应用基于Electron，使用electron-builder打包。 [Electron](https://www.electronjs.org/) · [electron-builder](https://www.electron.build/)
- 界面使用Nuxt、Vue和Nuxt UI，图标来自Lucide，动画使用GSAP，字体为阿里妈妈方圆体。 [Nuxt](https://nuxt.com/) · [Vue](https://vuejs.org/) · [Nuxt UI](https://ui.nuxt.com/) · [Lucide](https://lucide.dev/) · [GSAP](https://gsap.com/) · [阿里妈妈方圆体 VF](app/assets/fonts/AlimamaFangYuanTiVF.ttf)

## 许可证与免责声明

QuickPlay是独立开发的开源项目，按现状提供，供学习和技术交流。第三方音乐服务的使用受相应服务条款和账号权限约束。歌曲、歌词、封面和第三方商标的相关权利归各自权利人所有。

QuickPlay源代码以Apache License 2.0发布。担保与责任限制见许可证第7、8 条。 [许可证全文](LICENSE)
