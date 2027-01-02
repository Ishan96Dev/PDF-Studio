// What is known about a model, as small labels.
import type { ModelInfo, Price } from '../../../../shared/features/ai'
import styles from './picker.module.css'

export const PRICE_NAMES: Record<Price, string> = {
  'free-endpoint': 'Free endpoint',
  'free-tier': 'Free tier',
  paid: 'Paid',
  local: 'Local'
}

export function tagsOf(model: ModelInfo): string[] {
  return [
    model.price && PRICE_NAMES[model.price],
    model.cloud && 'Cloud',
    model.reasoning && 'Reasoning',
    model.vision && 'Vision',
    model.ocr && 'OCR',
    model.agent && 'Agent',
    model.busy && 'Often busy'
  ].filter((tag): tag is string => !!tag)
}

export function Tags({ model }: { model: ModelInfo }) {
  const tags = tagsOf(model)
  if (!tags.length) return null
  return (
    <span className={styles.tags}>
      {tags.map((tag) => (
        <span key={tag} className={`${styles.tag} ${/^(Free|Local)/.test(tag) ? styles.good : ''}`}>
          {tag}
        </span>
      ))}
    </span>
  )
}
