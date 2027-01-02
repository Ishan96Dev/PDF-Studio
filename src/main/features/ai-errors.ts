// What went wrong, in words that give the real reason. A provider's own text is
// only quoted cut short and with anything like a key taken out.
import { isLocal, PROVIDER_NAMES, type KeyStatus, type ProviderId } from '../../shared/features/ai'

export type Failure = { status?: KeyStatus; error: string }

// What an error answer means. `body` is looked at, never shown here.
export function classify(provider: ProviderId, status: number, body: string): KeyStatus {
  const text = body.toLowerCase()
  const noCredit = /insufficient_quota|insufficient credit|credit balance|billing|exceeded your current quota/.test(text)
  if (status === 401) return 'Invalid key'
  if (status === 402) return 'No credit or quota'
  if (status === 429) return noCredit ? 'No credit or quota' : 'Rate limited'
  if (/api key not valid|api_key_invalid|invalid api key|incorrect api key/.test(text)) return 'Invalid key'
  if (noCredit) return 'No credit or quota'
  if (status === 403) {
    // NVIDIA answers a wrong key with this.
    return provider === 'nvidia' && /authorization failed/.test(text) ? 'Invalid key' : 'No access to this model'
  }
  if (status === 404) return 'No access to this model'
  if (status >= 500 || status === 408) return 'Could not reach provider'
  if (status === 400 && /model.{0,80}(not found|does not exist|not supported|invalid)|invalid model/.test(text)) {
    return 'No access to this model'
  }
  return 'Not verified'
}

export const nameOf = (provider: ProviderId): string =>
  provider === 'custom' ? 'The server' : PROVIDER_NAMES[provider].replace(/ \(.*/, '')

// The provider's message, safe to show.
export function detail(body: string, key: string): string {
  let said = ''
  try {
    const json = JSON.parse(body)
    const error = Array.isArray(json) ? json[0]?.error : (json.error ?? json)
    said = String(typeof error === 'string' ? error : (error?.message ?? error?.detail ?? error?.title ?? ''))
  } catch {
    if (!body.trimStart().startsWith('<')) said = body
  }
  if (key) said = said.split(key).join('[key]')
  return said
    .replace(/(nvapi-|sk-|AIza|Bearer\s+)[^\s"']+/g, '[key]')
    .replace(/\s+/g, ' ')
    .replace(/[\s.]+$/, '')
    .slice(0, 180)
}

const TOO_LONG = 'That is too much text for this model. Choose fewer pages.'

export function failure(provider: ProviderId, status: number, body: string, key: string): Failure {
  const name = nameOf(provider)
  if (status === 413 || /context.{0,20}(length|window)|too long|maximum.{0,20}tokens/i.test(body)) return { error: TOO_LONG }
  const kind = classify(provider, status, body)
  const why = detail(body, key)
  const quoted = why ? `: ${why}` : ''
  if (/DEGRADED/.test(body)) {
    return { error: `This model is out of service at ${name} right now. Choose another model.` }
  }
  if (/multimodal|does not support image|image input/i.test(body) && status === 400) {
    return { error: 'This model does not take images. Choose a model tagged Vision.' }
  }
  const error: Record<KeyStatus, string> = {
    Active: '',
    'Invalid key': isLocal(provider)
      ? `${name} wants an API token (${status}). Add it in AI settings.`
      : `${name} did not accept the key (${status}). Check it in AI settings.`,
    'No credit or quota': `The key has no credit or quota left at ${name} (${status}).`,
    'Rate limited': `${name} says there were too many requests (429). Wait a moment and try again.`,
    'No access to this model':
      status === 404
        ? `${name} does not offer this model to this key (404). Choose another model.`
        : `This key cannot use this model at ${name} (${status})${quoted}. Choose another model.`,
    'Could not reach provider': `${name} has a problem right now (${status})${quoted}. Try again, or choose another model.`,
    'Not verified': `${name} refused the request (${status})${quoted}.`
  }
  return { status: kind === 'Not verified' ? undefined : kind, error: error[kind] }
}

// The request never got an answer.
export function unreachable(provider: ProviderId, thrown: unknown): string {
  const name = nameOf(provider)
  if (isLocal(provider)) return `${name} is not running on this PC. Start its server, then press Refresh.`
  const code = /net::ERR_[A-Z_]+|E[A-Z]{4,}/.exec(String((thrown as Error)?.message ?? thrown))?.[0]
  return `Could not connect to ${name}${code ? ` (${code})` : ''}. Check your internet connection, proxy or firewall.`
}

export const noAnswer = (provider: ProviderId, seconds: number): string =>
  `${nameOf(provider)} did not answer within ${seconds} seconds. The model may be busy: try again or choose another.`
