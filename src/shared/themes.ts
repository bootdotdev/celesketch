import { isAttached, type Connection, type Endpoint, type Model } from './model'

export const COLOR_SLOTS = ['theme-1', 'theme-2', 'theme-3', 'theme-4', 'theme-5'] as const
type ColorSlot = typeof COLOR_SLOTS[number]

export const THEMES = {
  celesketch: {
    name: 'Celesketch',
    colors: {
      'theme-1': '#39dbe9',
      'theme-2': '#879eff',
      'theme-3': '#ffac63',
      'theme-4': '#28a398',
      'theme-5': '#c8edff',
    },
  },
  ember: {
    name: 'Ember',
    colors: {
      'theme-1': '#ffc783',
      'theme-2': '#ed887c',
      'theme-3': '#8dcbd4',
      'theme-4': '#c57599',
      'theme-5': '#ffe9c5',
    },
  },
  orchid: {
    name: 'Orchid',
    colors: {
      'theme-1': '#c7a2ff',
      'theme-2': '#ee97c4',
      'theme-3': '#87e3cb',
      'theme-4': '#8084d5',
      'theme-5': '#f8dcec',
    },
  },
} satisfies Record<string, { name: string; colors: Record<ColorSlot, string> }>

export type ThemeId = keyof typeof THEMES
export const DEFAULT_THEME: ThemeId = 'celesketch'
export const DEFAULT_COLOR = '#c2beb6'
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

export function isTheme(value: unknown): value is ThemeId {
  return typeof value === 'string' && Object.hasOwn(THEMES, value)
}

function isSlot(value: string): value is ColorSlot {
  return COLOR_SLOTS.some(slot => slot === value)
}

export function isColor(value: unknown): value is string {
  return typeof value === 'string' && (isSlot(value) || HEX_COLOR.test(value))
}

export function resolveColor(color?: string, theme: ThemeId = DEFAULT_THEME): string {
  if (!color) return DEFAULT_COLOR
  return isSlot(color) ? THEMES[theme].colors[color] : color
}

export function pipeColors(conn: Connection, model: Model) {
  const endpointColor = (end: Endpoint) => isAttached(end)
    ? resolveColor(model.components[end.componentId]?.color, model.theme) : undefined
  if (conn.color) {
    const color = resolveColor(conn.color, model.theme)
    return { fromColor: color, toColor: color }
  }
  const from = endpointColor(conn.from)
  const to = endpointColor(conn.to)
  const fromColor = from ?? to ?? DEFAULT_COLOR
  return { fromColor, toColor: to ?? fromColor }
}
