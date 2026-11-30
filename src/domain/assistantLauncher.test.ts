import { describe, expect, it } from 'vitest'
import { draggedLauncherPlacement, launcherPosition } from './assistantLauncher'
describe('assistant launcher floating positioning', () => {
  const viewport = { left:0, top:0, width:1366, height:768 }
  it('defaults to the bottom right inside the viewport', () => {
    expect(launcherPosition(viewport, {})).toEqual({ x:1334, y:736 })
  })
  it('allows dragging over content and the sidebar in both directions', () => {
    for (const point of [{x:650,y:300},{x:100,y:200}]) {
      expect(launcherPosition(viewport, draggedLauncherPlacement(viewport, point))).toEqual(point)
    }
  })
  it('keeps the entire ball within window boundaries', () => {
    expect(launcherPosition(viewport, draggedLauncherPlacement(viewport, {x:-100,y:9999}))).toEqual({x:32,y:736})
  })
  it('rescales a saved position when the window shrinks', () => {
    const placement = draggedLauncherPlacement(viewport, {x:683,y:384})
    expect(launcherPosition({left:0,top:0,width:1000,height:700}, placement)).toEqual({x:500,y:350})
  })
  it('handles a window smaller than the usual inset', () => {
    const small = { left:0, top:0, width:48, height:48 }
    expect(launcherPosition(small, draggedLauncherPlacement(small, { x:-10, y:999 }))).toEqual({ x:24, y:24 })
  })
})
