<p align="center">
  <img src="brand/readme-hero.webp" alt="戴耳机的兔子和QuickPlay播放器">
</p>

<h1 align="center">QuickPlay</h1>

<p align="center">
  <a href="README.md">English</a>
  · <strong>简体中文</strong>
</p>

<p align="center">
  QuickPlay是一款开源桌面音乐播放器。<br>
  用桌面小窗切歌、调音量，悬浮歌词跟着播放进度走。
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><img src="https://img.shields.io/github/v/release/CherryCuteCN/QuickPlay?label=Release&amp;logo=github&amp;style=flat-square" alt="QuickPlay最新版"></a>
  <a href=".github/workflows/verify.yml"><img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&amp;logoColor=white&amp;style=flat-square" alt="Node.js 24"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/pnpm-12.16.1-F69220?logo=pnpm&amp;logoColor=white&amp;style=flat-square" alt="pnpm 12.16.1"></a>
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><strong>下载 QuickPlay</strong></a>
  · <a href="#兼容性">兼容性</a>
  · <a href="#开发">开发</a>
  · <a href="#赞助">赞助</a>
</p>

## 兼容性

### 桌面平台

| 平台 | 架构 | 安装包 | 系统入口与控制 |
| --- | --- | --- | --- |
| macOS | 通用版（Apple芯片与Intel处理器） | DMG | 菜单栏 |
| Windows | x64，ARM设备可通过x64模拟运行 | NSIS安装程序（`.exe`） | 系统托盘 |
| Linux | x64和ARM64 | AppImage | 在支持系统托盘的桌面环境中显示托盘图标，并通过MPRIS接入系统媒体控制 |

### 音乐服务

| 提供商 |
| --- |
| QQ音乐 |

## 快速上手

1. 下载对应系统的安装包，按提示安装或直接运行。
2. 打开**搜索**，查找歌曲、歌手和歌单。
3. 想听收藏的歌曲或打开自己的歌单，在**设置 → 提供商**里按提示扫码登录。

能听哪些歌、能选哪些音质，取决于音乐服务的曲库和账号权限。

## 功能

| 功能 | 说明 |
| --- | --- |
| 播放胶囊 | 在小窗里管理播放队列、调音量、切换播放模式。小窗配色随歌曲封面变化，有副歌标记时可以直接跳到副歌。 |
| 搜索与音乐库 | 查看歌手、专辑和歌单详情。音乐库里可以翻看本机播放记录和账号收藏，面板可以贴在屏幕左边或右边。 |
| 悬浮歌词 | 歌词跟随播放进度，可换字体、调字号。锁定歌词后，仍可点击歌词下方的窗口。 |
| 音质 | 自动选用可用的最高音质，也可以指定偏好的档位。播放器会显示当前歌曲实际使用的音质。 |
| 桌面体验 | 自定义全局快捷键、切换主题，界面支持简体中文和英文。 |

## 插件

在「设置 → 插件」中安装第三方歌曲提供商或使用 Vue 等框架编写的界面插件。支持的界面位置、应用权限和打包方式见 [QuickPlay 插件开发文档](docs/guide/plugins.md)。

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
| [`packages/providers`](packages/providers/) | 接入音乐服务，处理登录、搜索、曲库读取和音频流 |
| [`packages/lyrics`](packages/lyrics/) | 歌词分段及播放时间同步 |
| [`packages/notify`](packages/notify/)、[`packages/log`](packages/log/) 和 [`packages/updater`](packages/updater/) | 播放通知、诊断日志及脱敏、应用更新 |

## 赞助

如果你想支持 QuickPlay 的开发，欢迎[在爱发电赞助](https://ifdian.net/a/dongguacute)。

## 致谢

- 桌面应用基于Electron，使用electron-builder打包。 [Electron](https://www.electronjs.org/) · [electron-builder](https://www.electron.build/)
- 界面使用Nuxt、Vue和Nuxt UI，图标来自Lucide，动画使用GSAP，字体为阿里妈妈方圆体。 [Nuxt](https://nuxt.com/) · [Vue](https://vuejs.org/) · [Nuxt UI](https://ui.nuxt.com/) · [Lucide](https://lucide.dev/) · [GSAP](https://gsap.com/) · [阿里妈妈方圆体 VF](app/assets/fonts/AlimamaFangYuanTiVF.ttf)

## 许可证与免责声明

QuickPlay是独立开发的开源项目，按现状提供，供学习和技术交流。第三方音乐服务的使用受相应服务条款和账号权限约束。歌曲、歌词、封面和第三方商标的相关权利归各自权利人所有。

QuickPlay源代码以Apache License 2.0发布。担保与责任限制见许可证第7、8 条。 [许可证全文](LICENSE)
