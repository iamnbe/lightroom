const PATHS: Record<string, string> = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M8 5L4 9l4 4M4 9h10.5a5 5 0 010 10H10',
  redo: 'M16 5l4 4-4 4M20 9H9.5a5 5 0 000 10H14',
  compare: 'M12 3v18M5 5h14v14H5z',
  export: 'M12 3v12M7 8l5-5 5 5M5 14v6h14v-6',
  plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  light: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z',
  color: 'M9.5 13.6V5.5a2.5 2.5 0 015 0v8.1a4.5 4.5 0 11-5 0zM12 9v7M12 16.6a.7.7 0 100 1.4.7.7 0 000-1.4z',
  effects: 'M4 4h16v16H4zM12 7.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z',
  curve: 'M4 20C9 20 9 4 20 4M4 4v16h16',
  mask: 'M21 12h.01M19.8 16.5h.01M16.5 19.8h.01M12 21h.01M7.5 19.8h.01M4.2 16.5h.01M3 12h.01M4.2 7.5h.01M7.5 4.2h.01M12 3h.01M16.5 4.2h.01M19.8 7.5h.01M12 7.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z',
  subject: 'M12 4a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5',
  object: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  minus: 'M5 12h14',
  eyeOff: 'M4 4l16 16M9.9 5.3A9.6 9.6 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.8M6.3 7.1A16.6 16.6 0 002 12s4 7 10 7a9.5 9.5 0 004.4-1.1M9.9 9.9a3 3 0 004.2 4.2',
  brush: 'M14 4l6 6-8.5 8.5a3 3 0 01-4.2 0l-1.8-1.8a3 3 0 010-4.2zM4 20c2 0 3-1 3-3',
  linear: 'M4 4h16M4 9h16M4 14h16M4 19h16',
  radial: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  invert: 'M12 3a9 9 0 100 18zM12 3a9 9 0 010 18',
  heal: 'M13.5 4.5l6 6-8.5 8.5H7l-3-3a1.4 1.4 0 010-2zM8.5 9.5l6 6M11 19h9',
  detail: 'M12 4l7 16H5z',
  crop: 'M6 2v16h16M2 6h16v16',
  presets: 'M15 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM9 9.5a5.5 5.5 0 105.4 6.4M9.5 9.5H9',
  adjust: 'M4 6h8M16 6h4M14 4a2 2 0 100 4 2 2 0 000-4zM4 12h2M10 12h10M8 10a2 2 0 100 4 2 2 0 000-4zM4 18h9M17 18h3M15 16a2 2 0 100 4 2 2 0 000-4z',
  mixer: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6zM12 4v5M18.9 16l-4.3-2.5M5.1 16l4.3-2.5',
  grading: 'M12 4a3.2 3.2 0 100 6.4A3.2 3.2 0 0012 4zM7 12.6A3.2 3.2 0 107 19a3.2 3.2 0 000-6.4zM17 12.6a3.2 3.2 0 100 6.4 3.2 3.2 0 000-6.4z',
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
