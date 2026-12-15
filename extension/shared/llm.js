/**
 * Unified OpenAI & DeepSeek chat completions client + deterministic prompt/response parsers.
 */
import { PROVIDER_PRESETS } from "./defaults.js";

export function buildChatEndpoint(baseUrl) {
  const raw = (baseUrl || "").trim().replace(/\/+$/, "");
  if (!raw) return "";
  if (raw.endsWith("/chat/completions")) return raw;
  return `${raw}/chat/completions`;
}

export function extractJsonObject(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  let cleaned = rawText.trim();
  // Strip <think>...</think> blocks emitted by reasoning models like deepseek-reasoner
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Strip ```json ... ``` fences
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function buildWordLookupMessages({ word, contextSentence, pageTitle, targetLang = "简体中文" }) {
  const system = `你是专业双语阅读与词汇导师 Wren。请结合上下文句子精准解析目标英文单词或短语，用${targetLang}输出严格合法的 JSON（不要输出多余说明）：
{
  "lemma": "单词原形（小写，如无可填原词）",
  "phonetic": "国际音标，如 /rɪˈzɪliənt/",
  "pos": "当前语境词性缩写，如 adj. / v. / n.",
  "contextMeaning": "在当前上下文句子中的精准中文释义（简明直击，不超过18字）",
  "coreMeanings": ["常见义项1（如 n. 弹性；恢复力）", "常见义项2"],
  "collocations": ["常用搭配1 简短释义", "常用搭配2 简短释义"],
  "contextTranslation": "上下文原句的自然中文翻译（若无上下文则给出一句地道例句及翻译）",
  "grammarNote": "一句话点出该词在句中的用法、搭配或词根记忆点（35字以内）"
}`;

  const userLines = [`目标词: ${word}`];
  if (contextSentence) userLines.push(`所在原句: ${contextSentence}`);
  if (pageTitle) userLines.push(`文章标题: ${pageTitle.slice(0, 120)}`);

  return [
    { role: "system", content: system },
    { role: "user", content: userLines.join("\n") }
  ];
}

export function buildSentenceLookupMessages({ text, pageTitle, targetLang = "简体中文" }) {
  const system = `你是专业双语阅读与语法导师 Wren。请将用户选中的英文句子或段落翻译为自然准确的${targetLang}，并提炼核心句法结构与高价值生词，输出严格合法的 JSON：
{
  "translation": "自然流畅的完整译文",
  "structure": "一句话拆解主干与核心从句/修饰结构（简明易懂，不超过60字）",
  "keyWords": [
    { "word": "原词", "lemma": "原形", "pos": "词性", "meaning": "句中释义" }
  ]
}
注意：keyWords 提取 2 到 4 个值得积累的核心词或短语。`;

  const userLines = [`选中文本: ${text}`];
  if (pageTitle) userLines.push(`来源标题: ${pageTitle.slice(0, 120)}`);

  return [
    { role: "system", content: system },
    { role: "user", content: userLines.join("\n") }
  ];
}

export function buildBatchParagraphMessages({ paragraphs, pageTitle, targetLang = "简体中文" }) {
  const system = `你是专业沉浸式网页翻译引擎 Wren。请将输入的 JSON 数组中的每一段网页文本翻译为准确、地道、符合母语阅读习惯的${targetLang}。
要求：
1. 保留专有名词、代码标识符、URL、数字与技术术语的准确性；如果某段本来就是${targetLang}或纯代码/符号，直接返回空字符串 ""。
2. 必须严格输出如下 JSON 格式，id 与输入一一对应，绝不漏项或合并段落：
{
  "translations": [
    { "id": 0, "text": "对应段落译文" }
  ]
}`;

  const payload = JSON.stringify({
    title: (pageTitle || "").slice(0, 100),
    items: paragraphs.map((text, idx) => ({ id: idx, text }))
  });

  return [
    { role: "system", content: system },
    { role: "user", content: payload }
  ];
}

export function formatApiError(status, bodyText, providerLabel) {
  if (status === 401) {
    return `${providerLabel} API Key 无效或已过期（HTTP 401），请在 Wren 设置中检查密钥。`;
  }
  if (status === 402) {
    return `${providerLabel} 账户余额不足（HTTP 402），请检查对应平台额度。`;
  }
  if (status === 429) {
    return `${providerLabel} 请求过于频繁或触发限流（HTTP 429），请稍后重试。`;
  }
  let detail = "";
  try {
    const parsed = JSON.parse(bodyText);
    detail = parsed?.error?.message || parsed?.message || "";
  } catch {
    detail = (bodyText || "").slice(0, 120);
  }
  return `${providerLabel} 请求失败（HTTP ${status}）${detail ? `：${detail}` : ""}`;
}

export async function callChatCompletion({
  providerId,
  providerConfig,
  messages,
  jsonMode = true,
  temperature = 0.2,
  maxTokens = 900,
  fetchImpl = fetch,
  timeoutMs = 35000
}) {
  const preset = PROVIDER_PRESETS[providerId] || PROVIDER_PRESETS.openai;
  const apiKey = (providerConfig?.apiKey || "").trim();
  if (!apiKey) {
    throw new Error(`尚未配置 ${preset.label} API Key，请点击右上角 Wren 图标在本地填入密钥。`);
  }

  const endpoint = buildChatEndpoint(providerConfig?.baseUrl || preset.baseUrl);
  if (!endpoint) {
    throw new Error(`${preset.label} Base URL 不能为空。`);
  }

  const model = (providerConfig?.model || preset.defaultModel).trim();
  const isReasoner = /reasoner|^o1|^o3/i.test(model);

  const body = {
    model,
    messages,
    max_tokens: maxTokens
  };
  if (!isReasoner) {
    body.temperature = temperature;
  }
  // Use response_format json_object when supported (both OpenAI and DeepSeek chat support it)
  if (jsonMode && !isReasoner) {
    body.response_format = { type: "json_object" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const rawBody = await res.text();
    if (!res.ok) {
      // Retry once without response_format if custom OpenAI-compatible model rejects json_object
      if (jsonMode && res.status === 400 && /response_format/i.test(rawBody)) {
        clearTimeout(timer);
        return callChatCompletion({
          providerId,
          providerConfig,
          messages,
          jsonMode: false,
          temperature,
          maxTokens,
          fetchImpl,
          timeoutMs
        });
      }
      throw new Error(formatApiError(res.status, rawBody, preset.label));
    }

    let data;
    try {
      data = JSON.parse(rawBody);
    } catch {
      throw new Error(`${preset.label} 返回了非 JSON 响应，请检查 Base URL 是否正确。`);
    }

    const content = data?.choices?.[0]?.message?.content || "";
    if (!content) {
      throw new Error(`${preset.label} 返回内容为空。`);
    }
    return {
      content,
      model: data?.model || model,
      provider: preset.label,
      usage: data?.usage || null
    };
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`${preset.label} 请求超时（>${Math.round(timeoutMs / 1000)}s），请检查网络或切换模型。`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
