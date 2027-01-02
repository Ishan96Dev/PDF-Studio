// Provider and model-family logos, shipped with the app (see
// THIRD-PARTY-NOTICES.md). They are the owners' marks, used only to name them.
import anthropic from '@lobehub/icons-static-svg/icons/anthropic.svg?url&no-inline'
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?url&no-inline'
import cohere from '@lobehub/icons-static-svg/icons/cohere-color.svg?url&no-inline'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?url&no-inline'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?url&no-inline'
import gemma from '@lobehub/icons-static-svg/icons/gemma-color.svg?url&no-inline'
import google from '@lobehub/icons-static-svg/icons/google-color.svg?url&no-inline'
import grok from '@lobehub/icons-static-svg/icons/grok.svg?url&no-inline'
import ibm from '@lobehub/icons-static-svg/icons/ibm.svg?url&no-inline'
import kimi from '@lobehub/icons-static-svg/icons/kimi-color.svg?url&no-inline'
import lmstudio from '@lobehub/icons-static-svg/icons/lmstudio.svg?url&no-inline'
import meta from '@lobehub/icons-static-svg/icons/meta-color.svg?url&no-inline'
import microsoft from '@lobehub/icons-static-svg/icons/microsoft-color.svg?url&no-inline'
import minimax from '@lobehub/icons-static-svg/icons/minimax-color.svg?url&no-inline'
import mistral from '@lobehub/icons-static-svg/icons/mistral-color.svg?url&no-inline'
import nvidia from '@lobehub/icons-static-svg/icons/nvidia-color.svg?url&no-inline'
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg?url&no-inline'
import openai from '@lobehub/icons-static-svg/icons/openai.svg?url&no-inline'
import openrouter from '@lobehub/icons-static-svg/icons/openrouter.svg?url&no-inline'
import poolside from '@lobehub/icons-static-svg/icons/poolside-color.svg?url&no-inline'
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg?url&no-inline'
import stepfun from '@lobehub/icons-static-svg/icons/stepfun-color.svg?url&no-inline'
import zai from '@lobehub/icons-static-svg/icons/zai.svg?url&no-inline'
import { Box, Server } from 'lucide-react'
import type { ProviderId } from '../../../../shared/features/ai'
import styles from './picker.module.css'

// Single-colour marks take the text's colour, so they show on light and dark.
const PLAIN = new Set([anthropic, grok, ibm, lmstudio, ollama, openai, openrouter, zai])

const PROVIDERS: Partial<Record<ProviderId, string>> = {
  nvidia,
  anthropic,
  openai,
  openrouter,
  google,
  ollama,
  lmstudio
}

// The first that the name matches; a family is often served under another's name.
const FAMILIES: [RegExp, string][] = [
  [/claude/, claude],
  [/gemini/, gemini],
  [/gemma/, gemma],
  [/qwen|qwq/, qwen],
  [/deepseek/, deepseek],
  [/kimi|moonshot/, kimi],
  [/glm|z-ai/, zai],
  [/minimax/, minimax],
  [/nemotron|nvidia|cosmos/, nvidia],
  [/llama|^meta/, meta],
  [/mistral|mixtral|codestral|magistral|pixtral/, mistral],
  [/gpt|openai|(^|\/)o\d/, openai],
  [/phi-?\d|microsoft/, microsoft],
  [/granite|ibm/, ibm],
  [/grok|x-ai/, grok],
  [/command|cohere/, cohere],
  [/step-|stepfun/, stepfun],
  [/laguna|poolside/, poolside]
]

export const familyOf = (model: string): string | undefined =>
  FAMILIES.find(([pattern]) => pattern.test(model.toLowerCase()))?.[1]

function Mark({ src }: { src: string }) {
  if (!PLAIN.has(src)) return <img className={styles.logo} src={src} alt="" />
  return <span className={`${styles.logo} ${styles.plain}`} style={{ maskImage: `url("${src}")` }} aria-hidden="true" />
}

export function ProviderLogo({ provider }: { provider: ProviderId }) {
  const src = PROVIDERS[provider]
  return src ? <Mark src={src} /> : <Server className={styles.logo} aria-hidden="true" />
}

export function ModelLogo({ model }: { model: string }) {
  const src = familyOf(model)
  return src ? <Mark src={src} /> : <Box className={styles.logo} aria-hidden="true" />
}
