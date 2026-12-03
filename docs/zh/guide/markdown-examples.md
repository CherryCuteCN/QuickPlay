# Markdown 扩展示例

本页展示 VitePress 内置的一些 Markdown 扩展。

## 语法高亮

VitePress 使用 [Shiki](https://github.com/shikijs/shiki) 提供语法高亮，并支持行高亮等附加功能：

**输入**

````md
```js{4}
export default {
  data () {
    return {
      msg: 'Highlighted!'
    }
  }
}
```
````

**输出**

```js{4}
export default {
  data () {
    return {
      msg: 'Highlighted!'
    }
  }
}
```

## 自定义容器

**输入**

```md
::: info
This is an info box.
:::

::: tip
This is a tip.
:::

::: warning
This is a warning.
:::

::: danger
This is a dangerous warning.
:::

::: details
This is a details block.
:::
```

**输出**

::: info
这是一个信息框。
:::

::: tip
这是一条提示。
:::

::: warning
这是一条警告。
:::

::: danger
这是一条危险警告。
:::

::: details
这是一个可折叠的详情块。
:::

## 更多

查看 [Markdown 扩展的完整列表](https://vitepress.dev/guide/markdown)。
