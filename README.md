# 对读

在浏览器中读英文文章。每句的英文和中文排在同一行，也能切换整段、搜索、留书签、修订和下载双语网页。窄屏下每句英文下方紧跟中文。

使用公开网址时由浏览器向原站请求正文。如果原站限制直接读取，可以拖动「收取网页」中的书签到书签栏，再从原页面取回选区或正文。也可直接复制英文粘贴。

默认用浏览器内置翻译或本地运行的 Mozilla Bergamot。首次下载语言包约 57 MB。想读更自然的中文，选择「用 ChatGPT 或 Gemini 精译」，自行复制编号原文和要求，再粘回译文。应用不索取或保存 API 密钥。网页文章的阅读记录留在当前浏览器，粘贴的文字不加入最近阅读。

## 开源组件

正文提取采用 [Mozilla Readability](https://github.com/mozilla/readability) 及 [Apache 2.0 许可声明](vendor/Readability-0.6.0.md)。[Mozilla Translations](https://github.com/mozilla/translations) 的英中模型、WebAssembly 组件和 [Firefox 加载器](https://github.com/mozilla-firefox/firefox/tree/main/toolkit/components/translations/bergamot-translator) 按 [MPL 2.0](mt/MPL-2.0.txt) 分发。原文件 URL、长度和 SHA-256 记录在 [weights.json](mt/weights.json) 中。每个文件按 250000 字节分片，按清单中的 parts 顺序拼接可恢复原文件。分片文件名是 SHA-256 的前 20 个字符。若网络慢，选择「导入离线语言包」可以直接使用对读离线版 HTML 里附带的模型。文件只在设备上读取。
