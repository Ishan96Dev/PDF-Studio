// Each provider's models, and what is known about them. A tag is only given on
// the provider's own word, or on what was checked; otherwise it is left off.
import { isCloudModel, type Effort, type ModelInfo, type Price, type ProviderId } from '../../shared/features/ai'

const LEVELS: Effort[] = ['low', 'medium', 'high']
const WITH_OFF: Effort[] = ['off', ...LEVELS]

const vision = { vision: true, ocr: true }
const thinks = { reasoning: true }

// NVIDIA's free endpoints (build.nvidia.com, "Free Endpoint"), with what each was
// seen to do with the built-in key on 2027-01-02. Its own list says little.
const NVIDIA_FREE: Record<string, Omit<ModelInfo, 'id' | 'price'>> = {
  'qwen/qwen4-35b-a3b': { ...thinks, ...vision, efforts: WITH_OFF },
  'nvidia/nemotron-3.5-super-vl-120b-a12b': { ...thinks, ...vision, efforts: WITH_OFF },
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning': { ...thinks, ...vision, efforts: WITH_OFF },
  'nvidia/nemotron-3.5-lightning-30b-a3b': { ...thinks, efforts: WITH_OFF },
  'nvidia/nemotron-3-ultra-550b-a55b': { ...thinks, efforts: WITH_OFF },
  'thinkingmachines/inkling-2-small': { ...thinks, ...vision },
  'thinkingmachines/inkling-2-mini': { ...thinks, ...vision },
  'poolside/laguna-xs-2.1': {},
  'moonshotai/kimi-k3.1-pro': { ...thinks, ...vision, busy: true },
  'minimaxai/minimax-m3.1-flash': { busy: true },
  'nvidia/nemotron-3.5-bolt-e4b': { busy: true },
  'stepfun-ai/step-5-preview': { busy: true },
  'z-ai/glm-5.3-flash': { busy: true }
}

// Gemini's price page (ai.google.dev/gemini-api/docs/pricing), read 2027-01-02.
const GEMINI_FREE =
  /^(gemini-helium|gemini-4-hydrogen|gemini-3\.8-flash|gemini-3\.6-flash|gemini-3\.5-flash-lite|gemini-3\.1-flash-lite|gemini-3-flash-preview|gemini-2\.5-flash-lite|gemma-4)/
const GEMINI_PAID = /^(gemini-4-carbon|gemini-4-neon|gemini-3\.1-pro)/

// Not for chat.
const NOT_CHAT = {
  nvidia: /embed|guard|clip|pii|topic|detector|retriever|translate|decider|decision|rerank/i,
  google: /tts|embedding|live|transcribe|image|banana|lyria|decision|omni|imagen|veo|audio|aqa/i,
  openai: /embedding|whisper|tts|dall-e|image|audio|realtime|moderation|transcribe|search|babbage|davinci|sora/i
}

type Raw = Record<string, any>

const named = (id: unknown): id is string => typeof id === 'string' && !!id && id.length <= 200

// Tags are only set when true, so that unknown stays unknown.
function model(id: string, tags: Omit<ModelInfo, 'id'>): ModelInfo {
  const set = Object.fromEntries(Object.entries(tags).filter(([, value]) => value))
  const out: ModelInfo = { id, ...set }
  if (out.vision || /ocr/i.test(id)) out.ocr = true
  return out
}

function openrouter(m: Raw): ModelInfo | null {
  if (!named(m.id)) return null
  const out = m.architecture?.output_modalities
  if (Array.isArray(out) && !out.includes('text')) return null
  const prices = [m.pricing?.prompt, m.pricing?.completion].map((p) => (typeof p === 'string' && p ? Number(p) : NaN))
  let price: Price | undefined
  if (prices.every((p) => p === 0)) price = 'free-endpoint'
  else if (prices.some((p) => p > 0)) price = 'paid'
  const reasoning = !!m.supported_parameters?.includes('reasoning')
  return model(m.id, {
    price,
    reasoning,
    agent: !!m.supported_parameters?.includes('tools'),
    vision: !!m.architecture?.input_modalities?.includes('image'),
    efforts: reasoning ? WITH_OFF : undefined
  })
}

function google(m: Raw): ModelInfo | null {
  const id = typeof m.name === 'string' ? m.name.replace(/^models\//, '') : ''
  if (!named(id) || NOT_CHAT.google.test(id)) return null
  if (!(m.supportedGenerationMethods?.includes('generateContent') ?? true)) return null
  const reasoning = m.thinking === true
  return model(id, {
    price: GEMINI_FREE.test(id) ? 'free-tier' : GEMINI_PAID.test(id) ? 'paid' : undefined,
    reasoning,
    agent: /^gemini/.test(id),
    // Every Gemini and Gemma 4 chat model reads images.
    vision: /^(gemini|gemma-4)/.test(id),
    // 2.5 takes a budget, which can be nought; later ones take a level.
    efforts: reasoning ? (/^gemini-2\.5-flash/.test(id) ? WITH_OFF : LEVELS) : undefined
  })
}

function anthropic(m: Raw): ModelInfo | null {
  if (!named(m.id)) return null
  const can = m.capabilities
  const reasoning = !!can?.thinking?.types?.adaptive?.supported
  return model(m.id, {
    price: 'paid',
    agent: /^claude/.test(m.id),
    reasoning: reasoning || !!can?.thinking?.supported,
    vision: !!can?.image_input?.supported,
    efforts: reasoning && can?.effort?.supported ? LEVELS : undefined
  })
}

// OpenAI's list gives only names, so abilities go by the family.
function openai(m: Raw): ModelInfo | null {
  if (!named(m.id) || NOT_CHAT.openai.test(m.id)) return null
  const reasoning = /^(o\d|gpt-([5-9]|\d\d))/.test(m.id) && !/chat/.test(m.id)
  return model(m.id, {
    price: 'paid',
    reasoning,
    agent: /^(o[34]|gpt-(4|[5-9]|\d\d))/.test(m.id) && !/instruct/.test(m.id),
    vision: /^(o[34]|gpt-(4o|4\.1|[5-9]|\d\d))/.test(m.id) && !/o3-mini/.test(m.id),
    efforts: reasoning ? LEVELS : undefined
  })
}

function nvidia(m: Raw): ModelInfo | null {
  if (!named(m.id) || NOT_CHAT.nvidia.test(m.id)) return null
  const known = NVIDIA_FREE[m.id]
  // All of these follow a list of actions but the smallest.
  if (known) return model(m.id, { price: 'free-endpoint', agent: !/bolt/.test(m.id), ...known })
  return model(m.id, { vision: m.model_type === 'vlm', reasoning: m.supports_thinking === true })
}

function ollama(m: Raw): ModelInfo | null {
  const id = m.name ?? m.model
  if (!named(id)) return null
  const can: string[] | undefined = m.capabilities
  if (can && !can.includes('completion')) return null
  const cloud = isCloudModel(id) || !!m.remote_host || !!m.remote_model
  const reasoning = !!can?.includes('thinking')
  return model(id, {
    price: cloud ? undefined : 'local',
    cloud,
    reasoning,
    agent: !!can?.includes('tools'),
    vision: !!can?.includes('vision'),
    efforts: reasoning ? WITH_OFF : undefined
  })
}

// LM Studio's newer list has `key` and `capabilities`, the older ones `id` and `type`.
function lmstudio(m: Raw): ModelInfo | null {
  const id = m.key ?? m.id
  if (!named(id) || /^(embedding|embeddings|decision)$/.test(m.type)) return null
  const options: string[] = m.capabilities?.reasoning?.allowed_options ?? []
  const efforts = (['off', ...LEVELS] as const).filter((level) => options.includes(level))
  // No price 'local': with LM Link the list also holds models on other machines,
  // and does not mark them.
  return model(id, {
    reasoning: !!m.capabilities?.reasoning,
    agent: !!m.capabilities?.trained_for_tool_use,
    vision: m.type === 'vlm' || !!m.capabilities?.vision,
    efforts: efforts.length ? [...efforts] : undefined
  })
}

// A custom server may say which models call tools, as OpenRouter does.
const plain = (m: Raw): ModelInfo | null =>
  named(m.id) ? model(m.id, { agent: !!m.supported_parameters?.includes?.('tools') }) : null

const READ: Record<ProviderId, (m: Raw) => ModelInfo | null> = {
  nvidia,
  anthropic,
  openai,
  openrouter,
  google,
  ollama,
  lmstudio,
  custom: plain
}

export function readModels(provider: ProviderId, body: unknown): ModelInfo[] {
  const { data, models } = (body ?? {}) as { data?: Raw[]; models?: Raw[] }
  const list = (Array.isArray(data) ? data : Array.isArray(models) ? models : []) as Raw[]
  const found = new Map<string, ModelInfo>()
  for (const raw of list) {
    const made = raw && READ[provider](raw)
    if (made) found.set(made.id, made)
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, 2000)
}
