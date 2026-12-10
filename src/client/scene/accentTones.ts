import { Color, SRGBColorSpace } from 'three'

export function accentTones(accent: string) {
  const color = new Color(accent)
  const { h, s } = color.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)
  return (lightness: number, saturation = 1) =>
    '#' + color.setHSL(h, s * saturation, lightness, SRGBColorSpace).getHexString(SRGBColorSpace)
}

export function emissionColor(accent: string, intensity = 1) {
  const color = new Color(accent)
  const peak = Math.max(color.r, color.g, color.b)
  if (peak === 0) return color.setScalar(0.65 * intensity)
  return color.multiplyScalar(intensity * Math.max(peak, 0.65) / peak)
}
