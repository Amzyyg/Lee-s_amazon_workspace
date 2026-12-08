// Breakpoints (DESIGN_APPROVAL section 7). Opus-owned.
export type BreakpointName = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

/** Lower bound (inclusive) in CSS px. */
export const BREAKPOINTS: Readonly<Record<BreakpointName, number>> = {
  xs: 0,
  sm: 640,
  md: 1024,
  lg: 1280,
  xl: 1600,
}

export const BREAKPOINT_ORDER: readonly BreakpointName[] = ['xs', 'sm', 'md', 'lg', 'xl']

export function breakpointFor(width: number): BreakpointName {
  if (width >= BREAKPOINTS.xl) return 'xl'
  if (width >= BREAKPOINTS.lg) return 'lg'
  if (width >= BREAKPOINTS.md) return 'md'
  if (width >= BREAKPOINTS.sm) return 'sm'
  return 'xs'
}
