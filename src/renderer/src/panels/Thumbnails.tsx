import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Session } from '../doc/session'
import type { Size } from '../view/layout'
import { PagePicture } from '../view/PagePicture'
import { scrollToPage } from '../view/state'
import { usePageSizes } from '../view/usePageSizes'
import { moveFocus, Note } from './common'
import styles from './Thumbnails.module.css'

// The width a thumbnail is drawn to; a very tall page is kept to twice that.
function thumbWidth(): number {
  return parseInt(getComputedStyle(document.documentElement).getPropertyValue('--thumb-width'), 10) || 0
}

type Props = {
  session: Session
  number: number
  size: Size
  most: number
  near: boolean
  current: boolean
}

const Thumbnail = memo(
  function Thumbnail({ session, number, size, most, near, current }: Props) {
    const turned = session.rotation % 180 !== 0
    const { w, h } = turned ? { w: size.h, h: size.w } : size
    const scale = Math.min(most / w, (2 * most) / h)
    return (
      <li>
        <button
          type="button"
          className={styles.item}
          aria-label={`Page ${number}`}
          aria-current={current ? 'page' : undefined}
          // One stop for the whole list; the arrows move within it.
          tabIndex={current ? 0 : -1}
          data-item
          data-thumb={number}
          onClick={() => scrollToPage(session.id, number)}
        >
          <span className={styles.frame} style={{ width: w * scale, height: h * scale }}>
            {near && (
              <PagePicture
                sessionId={session.id}
                doc={session.doc}
                number={number}
                scale={scale}
                rotation={session.rotation}
              />
            )}
          </span>
          <span className={styles.number}>{number}</span>
        </button>
      </li>
    )
  },
  // The session changes as pages are read; only what is drawn matters here.
  (a, b) =>
    a.session.id === b.session.id &&
    a.session.doc === b.session.doc &&
    a.session.rotation === b.session.rotation &&
    a.size === b.size &&
    a.near === b.near &&
    a.current === b.current
)

// Where each document's list was, so that it comes back drawn and in place.
const places = new WeakMap<object, { near: ReadonlySet<number>; top: number }>()

export function Thumbnails({ session }: { session: Session }) {
  const sizes = usePageSizes(session.doc)
  const list = useRef<HTMLOListElement>(null)
  const [most] = useState(thumbWidth)
  // Only what is near the visible part of the list is drawn.
  const key: object = session.history ?? session.doc
  const [near, setNear] = useState<ReadonlySet<number>>(() => places.get(key)?.near ?? new Set())
  const count = sizes?.length ?? 0

  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    element.scrollTop = places.get(key)?.top ?? 0
    return () => void places.set(key, { near: places.get(key)?.near ?? new Set(), top: element.scrollTop })
  }, [key, count > 0])
  useEffect(() => void places.set(key, { near, top: list.current?.scrollTop ?? 0 }), [key, near])

  useEffect(() => {
    if (!count) return
    const observer = new IntersectionObserver(
      (entries) =>
        setNear((old) => {
          const next = new Set(old)
          for (const entry of entries) {
            const number = Number((entry.target as HTMLElement).dataset.thumb)
            if (entry.isIntersecting) next.add(number)
            else next.delete(number)
          }
          return next
        }),
      { root: list.current, rootMargin: '50% 0px' }
    )
    for (const item of list.current!.querySelectorAll('[data-thumb]')) observer.observe(item)
    return () => observer.disconnect()
  }, [count])

  // The current page is kept in sight, scrolling this list and nothing else.
  useEffect(() => {
    const element = list.current
    const item = element?.children[session.page - 1]
    if (!element || !item) return
    const box = element.getBoundingClientRect()
    const own = item.getBoundingClientRect()
    if (own.top < box.top) element.scrollTop -= box.top - own.top
    else if (own.bottom > box.bottom) element.scrollTop += Math.min(own.bottom - box.bottom, own.top - box.top)
  }, [session.page, count])

  if (!sizes) return <Note>Reading pages…</Note>
  return (
    <ol ref={list} className={styles.list} data-night={session.night || undefined} onKeyDown={moveFocus}>
      {sizes.map((size, i) => (
        <Thumbnail
          key={i}
          session={session}
          number={i + 1}
          size={size}
          most={most}
          near={near.has(i + 1)}
          current={session.page === i + 1}
        />
      ))}
    </ol>
  )
}
