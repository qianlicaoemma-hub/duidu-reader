# 对读

在浏览器中读英文文章。每句的英文和中文排在同一行，也能切换整段、搜索、留书签、修订和下载双语网页。窄屏下每句英文下方紧跟中文。

**给朋友一个链接**　[公开书库](https://qianlicaoemma-hub.github.io/duidu-reader/#library) 可以按标题、作者或原文网址搜索。点 [Ian Duncan 的文章](https://qianlicaoemma-hub.github.io/duidu-reader/#ian) 会在读者的浏览器里从作者网站加载全文，优先取本机已存的版本，首次用浏览器或 Mozilla 快译。[原创对照稿](https://qianlicaoemma-hub.github.io/duidu-reader/#edition/save-button) 已经译好，不需要下载语言包。

**分享一篇文章**　点标题上方的「分享」。阅读链接只带原文位置或公开稿编号，个人译文和阅读记录不会随链接一起发出。想让朋友看到和你完全相同的译文，可以分享这一篇的 HTML 文件。原文和译文都是明文，请只分享你有权分享的内容。

**在英文网页读**。先把首页的「对读这页」拖到书签栏。打开文章，点击书签即可在新标签页自动翻译。只想读一段时，先选中英文。网页限制书签、跨页通信或弹窗时，可把正文直接粘贴到对读。动态加载的长文请先展开全文。

**粘贴即读**。把完整的公开网址或一段英文粘贴到空白输入框，默认自动开始。自己输入、编辑或只贴几个词时，可点「开始对读」。网址能否读取取决于原站的跨站策略。

**翻译和隐私**。默认快译使用已就绪的浏览器英中翻译或本机运行的 Mozilla Bergamot。浏览器首次使用可能下载约 57 MB 语言包。书签只在点击时取选区或可见正文，通过标签页间通信传递，不把正文放进网址。书签全文可以在「我的书架」里选择自动保存。未连接个人服务时不会自动提交给外部 AI。网址阅读记录和导入的对照页留在当前浏览器，选段和粘贴的文字不自动加入书架。共享译稿由站点独立收录，不会自动上传任何人的译文。可在阅读页点「AI 精译」手动导入 ChatGPT、AI Studio 或 Gemini 译文，保留手动修订。网页不索取或保存 API 密钥。

**个人 GPT**。仅适用于已连接本机个人服务的浏览器。连接后，可用同一个书签对读，正文与标题只在获得授权后经本机交给 OpenAI，使用个人 API 额度。网站授权需主动勾选，仅限本次可用预算。手动修订和已导入的精译会保留。未连接时不请求本机个人服务。

## 开源组件

正文提取采用 [Mozilla Readability](https://github.com/mozilla/readability) 及 [Apache 2.0 许可声明](vendor/Readability-0.6.0.md)。[Mozilla Translations](https://github.com/mozilla/translations) 的英中模型、WebAssembly 组件和 [Firefox 加载器](https://github.com/mozilla-firefox/firefox/tree/main/toolkit/components/translations/bergamot-translator) 按 [MPL 2.0](mt/MPL-2.0.txt) 分发。原文件 URL、长度和 SHA-256 记录在 [weights.json](mt/weights.json) 中。每个文件按 250000 字节分片，按清单中的 parts 顺序拼接可恢复原文件。分片文件名是 SHA-256 的前 20 个字符。若网络慢，选择「导入离线语言包」可以直接使用对读离线版 HTML 里附带的模型。文件只在设备上读取。
