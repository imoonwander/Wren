<img src="extension/icons/icon-128.png" width="72" alt="Wren">

# Wren

**查一个词，继续读下去。** 选中单词查看语境释义，收藏后可以在其他网页高亮复习。整段读不懂时，切换到双语对照。

[English](README.md) · Chromium / Manifest V3 · v0.0.12 · [MIT](LICENSE)

## 用一篇公开文章试用

1. 下载并解压源码。在 Chrome 打开 `chrome://extensions`，开启「开发者模式」，点「加载已解压的扩展程序」，选择包含 `manifest.json` 的 **extension/** 目录。
2. 新开或刷新普通网页，选中单词，按 **Alt+W** 查词。Mac 使用 Option 键。收藏到生词本，开启高亮，即可在其他网页复习。
3. 按 **Alt+T** 开关双语对照。快捷键冲突时，在 `chrome://extensions/shortcuts` 修改。浏览器设置页和部分受保护页面无法注入扩展。

**输入框快捷键**　双击 Alt（Mac 上为 Option）会发送选中文字并替换为译文。没有选区时可能发送整个输入框，请避开敏感表单。

快速查词和翻译可以不填密钥。需要 AI 语境解释时，在扩展设置里选择 OpenAI 或 DeepSeek，填入自己的 API Key，测试连接。服务商可能收费。自定义接口只填可信地址。

## 数据会去哪？

| 操作 | 涉及的数据 |
| --- | --- |
| 快速查词、发音 | 单词可能发往有道、Free Dictionary API 或 Google。播放发音时可能加载远程音频。 |
| 快速翻译 | 选区、输入文本或网页段落可能发往 Google，部分请求会将文本放进网址参数。 |
| AI 查词与翻译 | 配置的接口接收认证密钥与待处理文本，查词还可能带上原句和页面标题。 |
| 收藏生词 | 本地可能保存单词、原句、来源标题与网址。分享导出文件前请检查。 |

扩展在 HTTP 和 HTTPS 网页运行内容脚本，用于划词、高亮和翻译，也使用存储、右键菜单和当前标签页权限。可通过浏览器限制网站访问范围。密钥与设置保存在 `chrome.storage.local`，没有专用密钥库加密保护。请勿翻译机密文档。外部接口可能变更或限流。

## 开发与许可

使用 Node.js 20+、npm 和 Python 3，无需先安装项目依赖。

```sh
npm test
npm run build
```

打包后可加载 `dist/wren-unpacked-0.0.12/`，压缩包为 `dist/wren-ext-0.0.12.zip`。重新生成图标需安装 Pillow，再运行 `npm run icons`。

项目采用 [MIT](LICENSE)。第三方服务及返回内容另受各自条款约束，分发前请核对[服务列表](README.md#license-and-services)。
