import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../i18n'

export function Modal({ title, children, onClose, wide = false, className = '' }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; className?: string }) {
  const { t } = useI18n()
  const [closing, setClosing] = useState(false)
  const closeTimer = useRef<number>()
  const dialogRef = useRef<HTMLElement>(null)
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])
  useLayoutEffect(() => {
    if (dialogRef.current) dialogRef.current.inert = closing
  }, [closing])
  const close = () => {
    if (closing || closeTimer.current !== undefined) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { onClose(); return }
    setClosing(true)
    closeTimer.current = window.setTimeout(onClose, 150)
  }

  return <div className={`modal-backdrop ${closing ? 'is-closing' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
    <section ref={dialogRef} className={`modal ${wide ? 'wide' : ''} ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title}>
      <header><h2>{title}</h2><button className="icon-button" onClick={close} aria-label={t('cancel')}><X size={19}/></button></header>
      {children}
    </section>
  </div>
}
