export interface LauncherBounds { left:number; top:number; width:number; height:number }
export interface LauncherPlacement { x?:number; y?:number }
export const LAUNCHER_SIZE = 48
const inset = LAUNCHER_SIZE / 2 + 8
const clamp = (value:number, min:number, max:number) => Math.min(max, Math.max(min, value))
export function launcherPosition(bounds:LauncherBounds, placement:LauncherPlacement) {
  const offset = (length:number, fraction:number | undefined) => {
    const minimum = Math.min(inset, length / 2)
    const maximum = Math.max(minimum, length - inset)
    return minimum + clamp(fraction ?? 1, 0, 1) * (maximum - minimum)
  }
  return { x:bounds.left + offset(bounds.width, placement.x),
    y:bounds.top + offset(bounds.height, placement.y) }
}
export function draggedLauncherPlacement(bounds:LauncherBounds, point:{x:number;y:number}):LauncherPlacement {
  const fraction = (length:number, offset:number) => {
    const minimum = Math.min(inset, length / 2)
    const maximum = Math.max(minimum, length - inset)
    return maximum === minimum ? .5 : clamp((offset - minimum) / (maximum - minimum), 0, 1)
  }
  return { x:fraction(bounds.width, point.x - bounds.left), y:fraction(bounds.height, point.y - bounds.top) }
}
