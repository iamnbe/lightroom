interface Props {
  data: { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array } | null
}

function path(bins: Uint32Array, max: number, w: number, h: number) {
  const n = bins.length
  let d = `M0 ${h}`
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w
    const y = h - Math.min(1, Math.sqrt(bins[i] / max)) * h
    d += ` L${x.toFixed(1)} ${y.toFixed(1)}`
  }
  return d + ` L${w} ${h} Z`
}

export function Histogram({ data }: Props) {
  if (!data) return null
  const w = 120
  const h = 48
  let max = 1
  for (const arr of [data.r, data.g, data.b]) for (let i = 1; i < arr.length - 1; i++) max = Math.max(max, arr[i])
  return (
    <svg className="histogram" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-label="Histogram">
      <g style={{ mixBlendMode: 'screen' }}>
        <path d={path(data.r, max, w, h)} fill="rgba(255,70,70,0.55)" />
        <path d={path(data.g, max, w, h)} fill="rgba(70,220,90,0.55)" />
        <path d={path(data.b, max, w, h)} fill="rgba(80,130,255,0.6)" />
      </g>
    </svg>
  )
}
