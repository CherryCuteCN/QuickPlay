# 本地开发

参与 QuickPlay 开发前，请先阅读[贡献者行为准则](https://github.com/CherryCuteCN/QuickPlay/blob/main/CODE_OF_CONDUCT.md)。

## 环境要求

使用 Node.js 24（桌面端校验流程使用的版本）和 pnpm 12.16.1（固定在 `package.json` 中）。在仓库根目录执行：

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
```

安装过程使用已提交的锁文件，并生成 Nuxt 的渲染进程类型。

## 运行桌面应用

**终端 1** 启动 Nuxt 渲染进程。保持 3000 端口空闲，并让该终端保持运行。Electron 从 `http://localhost:3000` 载入渲染进程。

```sh
pnpm dev
```

**终端 2** 编译 Electron 主进程和预加载脚本，然后启动 QuickPlay。请在 Nuxt 报告就绪后再运行。

```sh
pnpm electron:dev
```

编辑 `app/` 下的文件时，Nuxt 会热更新界面。修改 Electron 主进程或预加载脚本后，退出 QuickPlay 并重新运行 `pnpm electron:dev` 以重新构建并启动。

## 检查与测试

```sh
pnpm lint
pnpm test
```

`pnpm lint` 会在 `app/`、`electron/`、工作区包和 `tests/` 上运行 Oxlint 与 TypeScript 检查。`pnpm test` 在 Node.js 中运行完整的 Vitest 测试。

需要随文件改动重跑测试时使用 `pnpm test:watch`。只运行单个测试文件时，把路径传给 `pnpm test`：

```sh
pnpm test tests/player/queue.test.ts
```

## 构建安装包

```sh
pnpm electron:pack --publish never
```

该命令生成应用图标与静态渲染产物，编译 Electron，并把当前平台的安装包写入 `release/`。`--publish never` 让构建只保留在本地。架构参数与签名要求见[发布指南](https://github.com/CherryCuteCN/QuickPlay/blob/main/electron/RELEASING.md)。

## 相关页面

- [目录结构](./project-structure.md)
- [插件接口](../plugins/index.md)
