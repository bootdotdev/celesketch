const paths = {
  'more': 'M4.5 11h2v2h-2zM11 11h2v2h-2zM17.5 11h2v2h-2z',
  'undo': 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5',
  'close': 'M6 6l12 12M18 6 6 18',
  'up': 'M6 15l6-6 6 6',
  'down': 'M6 9l6 6 6-6',
  'right': 'M9 6l6 6-6 6',
  'left': 'M15 6l-6 6 6 6',
  'controls': 'M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z',
  'star': 'm12 2 3.1 6.3 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1Z',
  'enter': 'M4 4l10 10M14 7v7H7M20 10v10H10',
  'ext': 'M9 6h9v9M18 6 6 18',
  'd-fwd': 'M3 12h17M14 6l6 6-6 6',
  'd-back': 'M21 12H4M10 6l-6 6 6 6',
  'd-both': 'M3 12h18M8 7l-5 5 5 5M16 7l5 5-5 5',
  'd-none': 'M4 12h16',
  'lock': 'M6 11h12v9H6zM9 11V5h6v6',
  'unlock': 'M6 11h12v9H6zM9 11V5h6v2',
  'share': 'M12 15V3m-4 4 4-4 4 4M8 10H5v11h14V10h-3',
  'link': 'M10 13a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7M14 11a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7',
  'x': 'M18.9 2H22l-6.9 7.9L23.2 22h-6.4l-5-7.5L5.2 22H2l8.3-9.5L2.5 2H9l4.6 6.8L18.9 2Zm-1.3 18h1.8L8 3.9H6.1L17.6 20Z',
  'linkedin': 'M2 2h20v20H2z M5 9v10h3V9z M4.8 6a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 0 0-3.4 0z M10 9v10h3v-5.4c0-2.7 3.4-3.1 3.4 0V19h3v-6c0-4.8-4.4-5.2-6.5-2.6V9z',
  'search': 'M4 4h12v12H4zM16 16l4.5 4.5',
  'trash': 'M4 7h16M9 7V4h6v3M7 7v13h10V7',
  'return': 'M9 6l-5 5 5 5M4 11h16',
  'check': 'M5 12.5l4.5 4.5L19 7.5',
} as const

export function Icon({ name }: { name: keyof typeof paths }) {
  const filled = name === 'more' || name === 'x' || name === 'linkedin'
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} fill={filled ? 'currentColor' : undefined} fillRule="evenodd" stroke={filled ? 'none' : undefined} /></svg>
}
