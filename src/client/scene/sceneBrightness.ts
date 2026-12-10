export const sceneBrightness = {
  componentIdle: 1.5,
  connectionIdle: 0.68,
  focusBoost: 1.06,
  unfocused: 0.17,
} as const

export function connectionLevel(focused: boolean, dim: boolean) {
  const { connectionIdle, focusBoost, unfocused } = sceneBrightness
  return connectionIdle * (focused ? focusBoost : dim ? unfocused : 1)
}
