import { useSearchParams } from 'react-router-dom'
import { profileTransform } from '@shared/template'
import type { PrinterProfile, TemplateField, TemplateLayout } from '@shared/types'
import { api, unwrap } from '../lib/api'
import { PrintError, usePrintData, usePrintReady } from './usePrintReady'

interface CalibrationData {
  layout: TemplateLayout
  profile: PrinterProfile | null
}

function anchorX(field: TemplateField): number {
  if (field.align === 'left') return field.xMm
  if (field.align === 'center') return field.xMm + field.widthMm / 2
  return field.xMm + field.widthMm
}

function CalibrationSheet({ layout, profile }: { layout: TemplateLayout; profile: PrinterProfile | null }) {
  const W = layout.pageWidthMm
  const H = layout.pageHeightMm
  const t = layout.table
  const infoLines = [
    `Sheet: ${W} × ${H} mm   Origin: top-left corner, mm`,
    profile
      ? `Profile: ${profile.name} — offset X ${profile.offsetXMm} mm, Y ${profile.offsetYMm} mm · scale X ${profile.scaleXPercent}%, Y ${profile.scaleYPercent}%`
      : 'Profile: none — raw field positions (no offset or scaling)',
    'Print at 100% / Actual size (no “fit to page”). Place the sheet on the pre-printed bill',
    'and check that each red mark sits on its dashed line, box or column.'
  ]

  const gridLines: number[] = []
  for (let x = 10; x < W; x += 10) gridLines.push(x)
  for (let y = 10; y < H; y += 10) gridLines.push(y)

  const colEdges: number[] = []
  let cx = t.xMm
  for (const w of t.colWidthsMm) {
    cx += w
    colEdges.push(cx)
  }

  return (
    <div
      className="calibration-sheet"
      style={{ width: `${W}mm`, height: `${H}mm`, ['--bill-accent' as string]: layout.replica.accent }}
    >
      <div className="bill-sheet-inner" style={{ transform: profileTransform(profile) }}>
        <svg
          width={`${W}mm`}
          height={`${H}mm`}
          viewBox={`0 0 ${W} ${H}`}
          xmlns="http://www.w3.org/2000/svg"
          style={{ display: 'block', overflow: 'visible' }}
        >
          {/* White base so the sheet stays opaque when previewed on screen */}
          <rect x={0} y={0} width={W} height={H} fill="#ffffff" />

          {/* 10 mm grid, 50 mm major lines */}
          {gridLines.map((x) => (
            <line key={`vx${x}`} x1={x} y1={0} x2={x} y2={H} stroke={x % 50 === 0 ? '#8c979b' : '#cfd6d8'} strokeWidth={x % 50 === 0 ? 0.28 : 0.12} />
          ))}
          {gridLines.map((y) => (
            <line key={`hy${y}`} x1={0} y1={y} x2={W} y2={y} stroke={y % 50 === 0 ? '#8c979b' : '#cfd6d8'} strokeWidth={y % 50 === 0 ? 0.28 : 0.12} />
          ))}

          {/* Ruler labels along the top and left edges */}
          {Array.from({ length: Math.floor(W / 20) + 1 }, (_, i) => i * 20).map((x) => (
            <text key={`tx${x}`} x={x + 0.6} y={3.4} fontFamily="'Courier Prime', monospace" fontSize={2.2} fill="#3d4a46">
              {x}
            </text>
          ))}
          {Array.from({ length: Math.floor(H / 20) + 1 }, (_, i) => i * 20).map((y) => (
            <text key={`ty${y}`} x={1.0} y={y - 0.8} fontFamily="'Courier Prime', monospace" fontSize={2.2} fill="#3d4a46">
              {y}
            </text>
          ))}

          {/* Table block */}
          <rect x={t.xMm} y={t.yMm} width={t.widthMm} height={t.heightMm} fill="none" stroke={layout.replica.accent} strokeWidth={0.45} />
          <line x1={t.xMm} y1={t.yMm + t.headerHeightMm} x2={t.xMm + t.widthMm} y2={t.yMm + t.headerHeightMm} stroke={layout.replica.accent} strokeWidth={0.35} />
          {colEdges.slice(0, -1).map((x, i) => (
            <line key={`col${i}`} x1={x} y1={t.yMm} x2={x} y2={t.yMm + t.heightMm} stroke={layout.replica.accent} strokeWidth={0.3} />
          ))}
          <text
            x={t.xMm + t.widthMm / 2}
            y={t.yMm + t.headerHeightMm / 2 + 1.1}
            textAnchor="middle"
            fontFamily="'Courier Prime', monospace"
            fontSize={3.4}
            fontWeight={700}
            fill={layout.replica.accent}
          >
            TABLE BLOCK · {t.widthMm} × {t.heightMm} mm
          </text>
          <text x={t.xMm + 1.4} y={t.yMm + t.heightMm - 1.4} fontFamily="'Courier Prime', monospace" fontSize={2.3} fill={layout.replica.accent}>
            x {t.xMm} · y {t.yMm} · header {t.headerHeightMm} mm
          </text>

          {/* Row baselines */}
          {Array.from({ length: layout.rows.maxRows }, (_, i) => layout.rows.startBaselineMm + i * layout.rows.rowHeightMm).map((y, i) => (
            <g key={`row${i}`}>
              <line
                x1={layout.rows.columns[0]?.xMm ?? t.xMm}
                y1={y}
                x2={t.xMm + t.widthMm}
                y2={y}
                stroke="#1a5fb4"
                strokeWidth={0.18}
                strokeDasharray="1.2 1.4"
              />
              <text x={t.xMm + t.widthMm - 0.4} y={y - 0.5} textAnchor="end" fontFamily="'Courier Prime', monospace" fontSize={1.9} fill="#1a5fb4">
                row {i + 1} · baseline {y.toFixed(1)}
              </text>
            </g>
          ))}

          {/* Template fields */}
          {layout.fields.map((field) => {
            const ax = anchorX(field)
            const label = `${field.label} · x ${field.xMm} · y ${field.yMm}`
            // Fields near the right edge get their label tucked inside the sheet so it isn't clipped.
            const onRight = field.xMm > W * 0.6
            const labelX = onRight ? Math.min(W - 1, field.xMm + field.widthMm) : field.xMm
            const labelAnchor = onRight ? 'end' : 'start'
            if (field.kind === 'rule') {
              return (
                <g key={field.id}>
                  <line x1={field.xMm} y1={field.yMm} x2={field.xMm + field.widthMm} y2={field.yMm} stroke="#b1342c" strokeWidth={0.3} strokeDasharray="1.2 0.8" />
                  <text x={labelX} y={field.yMm - 0.7} textAnchor={labelAnchor} fontFamily="'Courier Prime', monospace" fontSize={1.9} fill="#8f2b24">
                    {label}
                  </text>
                </g>
              )
            }
            return (
              <g key={field.id}>
                <line x1={field.xMm} y1={field.yMm} x2={field.xMm + field.widthMm} y2={field.yMm} stroke="#b1342c" strokeWidth={0.22} />
                <line x1={field.xMm} y1={field.yMm - 1.1} x2={field.xMm} y2={field.yMm + 0.5} stroke="#b1342c" strokeWidth={0.25} />
                <line x1={field.xMm + field.widthMm} y1={field.yMm - 1.1} x2={field.xMm + field.widthMm} y2={field.yMm + 0.5} stroke="#b1342c" strokeWidth={0.25} />
                {/* Anchor cross: where the text is anchored for the chosen alignment */}
                <line x1={ax - 0.9} y1={field.yMm} x2={ax + 0.9} y2={field.yMm} stroke="#b1342c" strokeWidth={0.45} />
                <line x1={ax} y1={field.yMm - 1.2} x2={ax} y2={field.yMm + 1.2} stroke="#b1342c" strokeWidth={0.45} />
                <text x={labelX} y={field.yMm - 1.5} textAnchor={labelAnchor} fontFamily="'Courier Prime', monospace" fontSize={1.9} fill="#8f2b24">
                  {label}
                </text>
              </g>
            )
          })}

          {/* Corner and centre registration marks */}
          {[
            [12, 12],
            [W - 12, 12],
            [12, H - 12],
            [W - 12, H - 12]
          ].map(([x, y], i) => (
            <g key={`reg${i}`}>
              <line x1={x - 2} y1={y} x2={x + 2} y2={y} stroke="#000" strokeWidth={0.35} />
              <line x1={x} y1={y - 2} x2={x} y2={y + 2} stroke="#000" strokeWidth={0.35} />
              <circle cx={x} cy={y} r={1.1} fill="none" stroke="#000" strokeWidth={0.25} />
            </g>
          ))}
          <g>
            <line x1={W / 2 - 2.5} y1={H / 2} x2={W / 2 + 2.5} y2={H / 2} stroke="#000" strokeWidth={0.3} />
            <line x1={W / 2} y1={H / 2 - 2.5} x2={W / 2} y2={H / 2 + 2.5} stroke="#000" strokeWidth={0.3} />
          </g>
          <rect x={0.15} y={0.15} width={W - 0.3} height={H - 0.3} fill="none" stroke="#000" strokeWidth={0.3} />

          {/* Legend & profile summary, below the bill fields */}
          <g>
            <rect x={t.xMm} y={205} width={t.widthMm} height={42} fill="none" stroke="#000" strokeWidth={0.3} />
            <text x={t.xMm + 2.4} y={210.6} fontFamily="'Courier Prime', monospace" fontSize={3.4} fontWeight={700} fill="#000">
              CabLedger — alignment test sheet
            </text>
            {infoLines.map((line, i) => (
              <text key={i} x={t.xMm + 2.4} y={215.2 + i * 4.3} fontFamily="'Courier Prime', monospace" fontSize={2.45} fill="#000">
                {line}
              </text>
            ))}
            <line x1={t.xMm + 2.4} y1={238.6} x2={t.xMm + 9} y2={238.6} stroke="#b1342c" strokeWidth={0.3} />
            <text x={t.xMm + 10.4} y={239.5} fontFamily="'Courier Prime', monospace" fontSize={2.3} fill="#000">
              template field  ·  green: table block  ·  blue dashed: row baselines  ·  grey: 10 mm grid
            </text>
          </g>
        </svg>
      </div>
    </div>
  )
}

export default function PrintCalibration() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const profileId = Number(params.get('profileId')) || 0

  const { data, error } = usePrintData<CalibrationData>(async () => {
    const layout = await unwrap(api.template.get())
    let profile: PrinterProfile | null = null
    if (profileId) {
      const boot = await unwrap(api.app.bootstrap())
      profile = boot.profiles.find((p) => p.id === profileId) ?? null
    }
    return { layout, profile }
  }, [profileId])

  usePrintReady(token, Boolean(data))

  if (error) return <PrintError message={error} />
  if (!data) return <div className="print-root" />

  return (
    <div className="print-root print-calibration">
      <style>{`@page { size: ${data.layout.pageWidthMm}mm ${data.layout.pageHeightMm}mm; margin: 0; }`}</style>
      <CalibrationSheet layout={data.layout} profile={data.profile} />
    </div>
  )
}
