# 打包与验收

插件源码需要打包成单个 `.quickplay-plugin.json` 安装包，再从 **设置 → 插件 → 安装插件** 载入。

## 打包命令

### 框架界面插件

```sh
pnpm plugin:pack examples/plugins/vue-panel ./vue-panel.quickplay-plugin.json
```

如果已经自备生产构建，可以输出为自包含的经典脚本 `dist/plugin.js`，并可选提供 `dist/plugin.css`，然后加上 `--prebuilt` 让打包工具跳过编译：

```sh
pnpm plugin:pack examples/plugins/vue-panel ./vue-panel.quickplay-plugin.json --prebuilt
```

包上限为 4 MiB。代码和依赖应合并到一个脚本，图片、字体等资源应内嵌。Vue 单文件组件、JSX 和模板在打包时编译。

### 声明式扩展

在仓库根目录运行以下命令可以打包声明式扩展示例（源码位于 `examples/plugins/panel`），然后用桌面应用的插件设置页安装并启用输出文件。

```sh
pnpm plugin:pack examples/plugins/panel ./example-controls.quickplay-plugin.json
```

文件上限为 256 KiB，单次扩展输出上限为 16 KiB。

## 桌面发布验收

可运行以下命令验证会话策略、进程检查、IPC 授权、心跳回收和网络转发。该组测试对 Electron 生命周期使用模拟对象。

```sh
pnpm test tests/plugins
```

在实际打包的应用中，还需验证以下行为。

1. 打开两个框架插件，确认各自正常显示并响应，记录设置窗口和两个插件视图的渲染进程 PID，确认三者不同。
2. 让一个测试插件的页面线程进入死循环。宿主应在约六秒后回收已启动的失联插件，关闭按钮、设置导航、另一插件和播放器仍可运行。重新打开面板应创建可响应的视图。
3. 尝试从插件导航到外站、读取另一个插件的资源、调用未授予的宿主接口，确认这些操作均被拒绝。
4. 在插件有进行中的 HTTPS 请求时分别关闭面板、切换设置页面和停用插件。确认请求取消，旧视图和旧接口均无法继续使用。
5. 滚动、缩放并改变设置窗口大小，确认原生视图保持在插件面板范围内，未遮住标题、导航或其他设置控件。
6. 从设置或插件面板打开独立窗口，确认切换原页面后窗口仍可用，原生关闭和停用插件均会回收窗口。
7. 在搜索、曲库及其他设置页打开测试面板，确认面板滚动时原生视图未遮住页面控件。
