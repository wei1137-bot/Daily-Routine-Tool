import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Sparkles } from 'lucide-react'
import { createPortal } from 'react-dom'
import { draggedLauncherPlacement, launcherPosition, LAUNCHER_SIZE, type LauncherBounds, type LauncherPlacement } from '../domain/assistantLauncher'

const storageKey = 'daily-routine:assistant-launcher-placement'
function savedPlacement():LauncherPlacement {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
    const result:LauncherPlacement = {}
    for (const key of ['x','y'] as const) {
      if (typeof saved?.[key] === 'number' && Number.isFinite(saved[key])) result[key] = Math.min(1, Math.max(0, saved[key]))
    }
    return result
  } catch { return {} }
}

export function AssistantLauncher({ hidden, label, onOpen }: { hidden:boolean; label:string; onOpen:() => void }) {
  const [bounds, setBounds] = useState<LauncherBounds>()
  const [placement, setPlacement] = useState<LauncherPlacement>(savedPlacement)
  const placementRef = useRef(placement)
  const drag = useRef<{ id:number; x:number; y:number; start:{x:number;y:number}; moved:boolean }>()
  const suppressClick = useRef(false)
  const [dragging, setDragging] = useState(false)
  useLayoutEffect(() => {
    const element = document.querySelector<HTMLElement>('.main-shell')
    const measure = () => {
      // Keep the ball clear of the page scrollbar without reserving a grid
      // column. The portal lets it move above both content and the sidebar.
      const scrollbar = element ? element.offsetWidth - element.clientWidth : 0
      setBounds({ left:0, top:0, width:document.documentElement.clientWidth - scrollbar, height:window.innerHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(document.documentElement)
    if (element) observer.observe(element)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  const point = bounds ? launcherPosition(bounds, placement) : { x:0, y:0 }
  const finish = (event:PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== event.pointerId) return
    suppressClick.current = drag.current.moved
    drag.current = undefined; setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    try { localStorage.setItem(storageKey, JSON.stringify(placementRef.current)) } catch { /* Position remains usable when storage is unavailable. */ }
  }
  return createPortal(<div className="assistant-launcher-layer">
    {!hidden && <button className={`assistant-launcher ${dragging ? 'is-dragging' : ''}`} aria-label={label}
      style={{ left:point.x - LAUNCHER_SIZE / 2, top:point.y - LAUNCHER_SIZE / 2, visibility:bounds ? 'visible' : 'hidden' }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || !bounds) return
        suppressClick.current = false
        drag.current = { id:event.pointerId, x:event.clientX, y:event.clientY, start:point, moved:false }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const current = drag.current
        if (!current || current.id !== event.pointerId || !bounds) return
        const dx = event.clientX - current.x, dy = event.clientY - current.y
        if (!current.moved && Math.hypot(dx, dy) < 5) return
        current.moved = true; setDragging(true)
        const next = draggedLauncherPlacement(bounds, { x:current.start.x + dx, y:current.start.y + dy })
        placementRef.current = next; setPlacement(next)
      }} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onClick={() => { if (suppressClick.current) { suppressClick.current = false; return }; onOpen() }}><Sparkles size={22}/></button>}
  </div>, document.body)
}
