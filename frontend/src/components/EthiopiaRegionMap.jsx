import { ORDINAL_BLUE, STATUS, fmtCompact } from '../config/chartTheme'

/** Fourteen dashboard regions keyed to data/ethiopia/reference/dimensions.py.
 *  Layout is schematic — not a CSA administrative map. */
export const ETHIOPIA_REGIONS = [
  { name: 'Tigray', x: 168, y: 10, w: 92, h: 52 },
  { name: 'Afar', x: 268, y: 42, w: 78, h: 88 },
  { name: 'Amhara', x: 132, y: 68, w: 128, h: 78 },
  { name: 'Benishangul-Gumuz', x: 36, y: 88, w: 90, h: 68 },
  { name: 'Oromia', x: 88, y: 154, w: 196, h: 118 },
  { name: 'Addis Ababa', x: 158, y: 186, w: 52, h: 34 },
  { name: 'Gambela', x: 18, y: 198, w: 68, h: 68 },
  { name: 'Dire Dawa', x: 304, y: 138, w: 52, h: 28 },
  { name: 'Harari', x: 304, y: 172, w: 44, h: 32 },
  { name: 'Somali', x: 252, y: 210, w: 128, h: 132 },
  { name: 'South West Ethiopia', x: 48, y: 278, w: 82, h: 58 },
  { name: 'Central Ethiopia', x: 136, y: 282, w: 82, h: 48 },
  { name: 'Sidama', x: 178, y: 334, w: 70, h: 42 },
  { name: 'South Ethiopia', x: 88, y: 338, w: 92, h: 68 },
]

// Value bins as a fraction of the largest region. Shared by the fill and the
// legend so the two can never disagree.
const BINS = [0.34, 0.67]

function binIndex(v, max) {
  if (!max || max <= 0) return 0
  const t = v / max
  if (t < BINS[0]) return 0
  if (t < BINS[1]) return 1
  return 2
}

function fillFor(row, max) {
  if (row?.status === 'shortage') return STATUS.serious
  if (row?.status === 'oversupply') return STATUS.warning
  if (row?.status === 'balanced') return STATUS.good
  return ORDINAL_BLUE[binIndex(Number(row?.value || 0), max)]
}

/**
 * Schematic region map.
 *
 *   regions:    [{ name, value, status?, detail? }] — `detail` is appended to
 *               the hover title (for example the park names behind a total).
 *   showValues: print the formatted value inside each tile under its name,
 *               so the figures are readable without hovering.
 *   format:     value formatter for the tile label (default compact, "11.7K").
 *   emptyLabel: tile label for a region with no row at all.
 *   legend:     show the three value bins with their numeric thresholds.
 */
export default function EthiopiaRegionMap({
  regions = [],
  selected,
  onSelect,
  valueLabel = 'value',
  showValues = false,
  format = fmtCompact,
  emptyLabel = '—',
  legend = false,
}) {
  const byName = Object.fromEntries(regions.map(r => [r.name, r]))
  const max = Math.max(0, ...regions.map(r => Number(r.value || 0)))
  const legendItems = max > 0 ? [
    { fill: ORDINAL_BLUE[0], label: `under ${format(BINS[0] * max)}` },
    { fill: ORDINAL_BLUE[1], label: `${format(BINS[0] * max)} to ${format(BINS[1] * max)}` },
    { fill: ORDINAL_BLUE[2], label: `${format(BINS[1] * max)} and above` },
  ] : []

  return (
    <div>
      <svg viewBox="0 0 400 430" role="img" aria-label="Ethiopia regions (schematic)"
           style={{ width: '100%', height: 'auto', maxHeight: 420 }}>
        {ETHIOPIA_REGIONS.map(tile => {
          const present = Object.prototype.hasOwnProperty.call(byName, tile.name)
          const row = byName[tile.name] || { name: tile.name, value: 0 }
          const active = selected === tile.name
          const fill = fillFor(row, max)
          const fg = fill === ORDINAL_BLUE[2] || fill === STATUS.serious ? '#FFFFFF' : '#0F172A'
          const small = tile.w < 55
          const nameSize = small ? 7 : 9
          const shortName = tile.name.length > 16 ? tile.name.split(' ')[0] : tile.name
          const valueText = present ? format(Number(row.value || 0)) : emptyLabel
          const title = `${tile.name}: ${present ? `${row.value ?? '—'} ${valueLabel}` : `no ${valueLabel} row`}`
            + `${row.status ? ` (${row.status})` : ''}${row.detail ? ` — ${row.detail}` : ''}`
          const cy = tile.y + tile.h / 2
          return (
            <g key={tile.name}>
              <rect
                data-testid={`region-${tile.name}`}
                x={tile.x} y={tile.y} width={tile.w} height={tile.h} rx={8}
                fill={fill}
                stroke={active ? '#0F172A' : '#FFFFFF'}
                strokeWidth={active ? 2.5 : 1.5}
                style={{ cursor: onSelect ? 'pointer' : 'default' }}
                onClick={() => onSelect && onSelect(tile.name)}
              >
                <title>{title}</title>
              </rect>
              {showValues ? (
                <>
                  <text
                    x={tile.x + tile.w / 2} y={cy - (small ? 4 : 6)}
                    textAnchor="middle" dominantBaseline="middle"
                    fill={fg} fontSize={nameSize} fontWeight={600}
                    style={{ pointerEvents: 'none', fontFamily: 'Inter, sans-serif' }}
                  >
                    {shortName}
                  </text>
                  <text
                    data-testid={`region-value-${tile.name}`}
                    x={tile.x + tile.w / 2} y={cy + (small ? 5 : 7)}
                    textAnchor="middle" dominantBaseline="middle"
                    fill={fg} fontSize={small ? 8 : 11} fontWeight={700}
                    style={{ pointerEvents: 'none', fontFamily: 'Inter, sans-serif', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {valueText}
                  </text>
                </>
              ) : (
                <text
                  x={tile.x + tile.w / 2} y={cy}
                  textAnchor="middle" dominantBaseline="middle"
                  fill={fg} fontSize={nameSize} fontWeight={600}
                  style={{ pointerEvents: 'none', fontFamily: 'Inter, sans-serif' }}
                >
                  {shortName}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {legend && legendItems.length > 0 && (
        <div className="region-map-legend" aria-label={`Colour bins, ${valueLabel}`}>
          {legendItems.map(item => (
            <span key={item.label} className="region-map-legend-item">
              <span className="region-map-legend-swatch" style={{ background: item.fill }} aria-hidden="true" />
              {item.label}
            </span>
          ))}
          <span className="region-map-legend-item">
            <span className="region-map-legend-swatch" style={{ background: ORDINAL_BLUE[0], opacity: 0.45 }} aria-hidden="true" />
            {emptyLabel} not in the table
          </span>
          <style>{`
            .region-map-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 8px; font-size: 11.5px; color: var(--text-secondary); }
            .region-map-legend-item { display: inline-flex; align-items: center; gap: 6px; }
            .region-map-legend-swatch { width: 12px; height: 12px; border-radius: 3px; display: inline-block; }
          `}</style>
        </div>
      )}
    </div>
  )
}
