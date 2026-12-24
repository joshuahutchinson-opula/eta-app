// components/ui/Sheet.tsx — the bottom sheet (a centred card from 900 px)
// and the modal. Both close on Escape and on the dimmed background, keep
// focus inside while open, and give it back when they close.
'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconButton, cls } from './Button'

function useOverlay(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const onClose = () => close.current()
    const before = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const el = ref.current
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])') ?? [])
    ;(focusables()[0] ?? el)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key === 'Tab') {
        const f = focusables()
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      before?.focus?.()
    }
  }, [open])
  return ref
}

interface OverlayProps {
  open: boolean
  onClose: () => void
  title?: ReactNode
  sub?: ReactNode
  children: ReactNode
  /** Buttons pinned at the end. */
  footer?: ReactNode
  label?: string
  className?: string
}

export function Sheet({ open, onClose, title, sub, children, footer, label, className }: OverlayProps) {
  const ref = useOverlay(open, onClose)
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div className="ui">
      <div className="ui-dim" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className={cls('ui-sheet', className)} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)} tabIndex={-1}>
        <span className="ui-grab" aria-hidden="true" />
        {title && (
          <div className="ui-overlay-h">
            <div><h2 className="ui-t2">{title}</h2>{sub && <p className="ui-sub" style={{ marginTop: 2 }}>{sub}</p>}</div>
            <IconButton icon="close" label="Close" size="sm" onClick={onClose} />
          </div>
        )}
        {children}
        {footer}
      </div>
    </div>,
    document.body
  )
}

export function Modal({ open, onClose, title, sub, children, footer, label, className, wide }: OverlayProps & { wide?: boolean }) {
  const ref = useOverlay(open, onClose)
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div className="ui">
      <div className="ui-dim" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className={cls('ui-modal', wide && 'wide', className)} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)} tabIndex={-1}>
        {title && (
          <div className="ui-overlay-h">
            <div><h2 className="ui-t2">{title}</h2>{sub && <p className="ui-sub" style={{ marginTop: 2 }}>{sub}</p>}</div>
            <IconButton icon="close" label="Close" size="sm" onClick={onClose} />
          </div>
        )}
        {children}
        {footer}
      </div>
    </div>,
    document.body
  )
}
