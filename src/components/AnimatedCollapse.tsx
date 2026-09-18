import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function AnimatedCollapse({ open, children }: { open: boolean; children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    // Hidden controls must leave keyboard navigation as soon as collapse starts.
    if (contentRef.current) contentRef.current.inert = !open
  }, [open])

  return <div className={`animated-collapse ${open ? 'is-open' : ''}`} aria-hidden={!open}>
    <div className="animated-collapse-content" ref={contentRef}>{children}</div>
  </div>
}
