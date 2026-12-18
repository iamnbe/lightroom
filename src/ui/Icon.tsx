const PATHS: Record<string, string> = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-3',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 000 10h3',
  compare: 'M12 3v18M5 5h14v14H5z',
  export: 'M12 3v12M7 8l5-5 5 5M5 14v6h14v-6',
  plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  light: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z',
  color: 'M12 3a9 9 0 100 18c1 0 1.5-.8 1.5-1.5 0-1.2-1-1.5-1-2.5S13 15.5 14 15.5h2a5 5 0 005-5C21 6.4 17 3 12 3zM7.5 11.5h.01M10 7.5h.01M15 7.5h.01',
  effects: 'M12 3l2 5 5 .5-4 3.5 1.5 5L12 14l-4.5 3 1.5-5-4-3.5 5-.5z',
  curve: 'M4 20C9 20 9 4 20 4M4 4v16h16',
  mask: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18',
  subject: 'M12 4a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5',
  brush: 'M14 4l6 6-8.5 8.5a3 3 0 01-4.2 0l-1.8-1.8a3 3 0 010-4.2zM4 20c2 0 3-1 3-3',
  linear: 'M4 4h16M4 9h16M4 14h16M4 19h16',
  radial: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  invert: 'M12 3a9 9 0 100 18zM12 3a9 9 0 010 18',
  heal: 'M4 20l6-6M14 4l6 6-8 8-6-6zM16 2l6 6',
  detail: 'M3 12h4l3-8 4 16 3-8h4',
  crop: 'M6 2v16h16M2 6h16v16',
  presets: 'M4 6h16M4 12h16M4 18h10',
  rotate: 'M4 12a8 8 0 1014-5.3M18 3v4h-4',
  flip: 'M12 3v18M8 7l-5 5 5 5zM16 7l5 5-5 5z',
  reset: 'M4 12a8 8 0 108-8H8M8 1L5 4l3 3',
  save: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7',
  select: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  auto: 'M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6zM18 13l.8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8z',
  pipette: 'M14.5 4.5a2.1 2.1 0 013 3L15 10l1 1-1.5 1.5-5-5L11 6l1 1zM10 9l-6 6v3h3l6-6',
  hdr: 'M3 7v10M3 12h5M8 7v10M11 7v10h2.5a3 3 0 003-3v-4a3 3 0 00-3-3zM19 17V7h2a2 2 0 010 4h-2l2.5 6',
  chevron: 'M6 9l6 6 6-6',
  blur: 'M12 3c3.5 4.2 6 7.6 6 11a6 6 0 01-12 0c0-3.4 2.5-6.8 6-11zM9 15a3 3 0 003 3',
}

export function Icon({ name, size = 22 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
