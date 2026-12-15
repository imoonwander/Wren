<img src="extension/icons/icon-128.png" width="72" alt="Wren">

# Wren

**Read a page in another language without losing your place.** Look up a word in its sentence, save it, and spot it again on other pages. Turn on bilingual reading when you need a whole paragraph.

[简体中文](README.zh-CN.md) · Chromium / Manifest V3 · v0.0.12 · [MIT](LICENSE)

## Try it on a public article

1. Download and extract the source. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the **extension/** directory containing `manifest.json`.
2. Open or refresh a regular web page. Select a word and press **Alt+W** (Option+W on Mac). Save a word to the vocabulary book and enable highlighting to review it on other pages.
3. Press **Alt+T** to toggle bilingual text. If a shortcut conflicts, change it at `chrome://extensions/shortcuts`. Browser settings pages and some protected sites block extensions.

**Input shortcut:** Double-tapping Alt (Option on Mac) translates and replaces selected text in an editable field. With no selection, the entire field can be sent. Avoid confidential forms.

Quick lookup and translation can work without a key. For contextual AI explanations, open the extension options, choose OpenAI or DeepSeek, enter your own key and test the connection. Provider charges may apply. Only configure a server you trust.

## What leaves the browser?

| Action | Data and destination |
| --- | --- |
| Quick lookup and pronunciation | The word may go to Youdao, Free Dictionary API or Google. Audio playback may fetch a remote recording. |
| Quick translation | Google may receive selected text, input text or paragraphs. Some requests include the text in the URL. |
| AI lookup and translation | The configured endpoint receives the API key for authentication and the requested text. Lookup may include the surrounding sentence and page title. |
| Saving vocabulary | Browser-local storage can include the word, sentence, source title and URL. Review exports before sharing. |

The content script runs on HTTP and HTTPS pages for selection, highlighting and translation. The extension also uses storage, the context menu and active-tab access. Limit site access in Chrome if you work with sensitive pages. Settings and keys are in `chrome.storage.local`, not an encrypted credential vault. Avoid translating private documents. External endpoints may change or rate-limit requests.

## Development

Use Node.js 20+ with npm and Python 3. No package install is required for tests or packaging.

```sh
npm test
npm run build
```

Load `dist/wren-unpacked-0.0.12/` to test the packaged extension. The distributable archive is `dist/wren-ext-0.0.12.zip`. Regenerating icons with `npm run icons` additionally requires Pillow.

## License and services

The project is distributed under [MIT](LICENSE). Service access and returned content are governed separately by [Youdao](https://dict.youdao.com/), [Free Dictionary API](https://dictionaryapi.dev/), [Google](https://policies.google.com/terms), [OpenAI](https://openai.com/policies/) and [DeepSeek](https://www.deepseek.com/). Check the relevant terms before distributing a build or reusing results.
