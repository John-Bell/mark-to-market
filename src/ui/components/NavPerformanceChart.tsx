import type { NavChartPointViewModel } from '../../store/selectors';

interface NavPerformanceChartProps {
  readonly series: readonly NavChartPointViewModel[];
  readonly label: string;
}

export function NavPerformanceChart({
  series,
  label,
}: NavPerformanceChartProps) {
  const width = 360;
  const height = 132;
  const padLeft = 4;
  const padRight = 8;
  const padTop = 12;
  const padBottom = 12;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const allValues = series.flatMap((pt) => [pt.navIndex, pt.hurdleNavIndex]);
  const rawMin = allValues.length > 0 ? Math.min(...allValues) : 95;
  const rawMax = allValues.length > 0 ? Math.max(...allValues) : 105;
  const span = Math.max(4, rawMax - rawMin);
  const minY = rawMin - span * 0.12;
  const maxY = rawMax + span * 0.12;
  const yRange = maxY - minY;

  const mapX = (idx: number, total: number) =>
    total <= 1 ? padLeft + innerW : padLeft + (idx / (total - 1)) * innerW;
  const mapY = (val: number) =>
    padTop + innerH - ((val - minY) / yRange) * innerH;

  const last = series[series.length - 1];
  const isBeating = last ? last.navIndex >= last.hurdleNavIndex : true;
  const lineColor = isBeating ? '#22C55E' : '#F43F5E';

  const navCoords = series.map((pt, idx) => ({
    x: mapX(idx, series.length),
    y: mapY(pt.navIndex),
  }));

  const hurdleCoords = series.map((pt, idx) => ({
    x: mapX(idx, series.length),
    y: mapY(pt.hurdleNavIndex),
  }));

  const navPolyline = navCoords
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');
  const hurdlePolyline = hurdleCoords
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');

  const areaPoints =
    navCoords.length >= 2
      ? `${navPolyline} ${navCoords[navCoords.length - 1]!.x.toFixed(1)},${height - padBottom} ${navCoords[0]!.x.toFixed(1)},${height - padBottom}`
      : '';

  const lastCoord = navCoords[navCoords.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-32"
      role="img"
      aria-label={label}
    >
      <defs>
        <linearGradient id="mtmNavFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lineColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
        </linearGradient>
      </defs>

      <line x1={0} y1={28} x2={width} y2={28} stroke="#232A38" strokeWidth={1} />
      <line x1={0} y1={68} x2={width} y2={68} stroke="#232A38" strokeWidth={1} />
      <line
        x1={0}
        y1={108}
        x2={width}
        y2={108}
        stroke="#232A38"
        strokeWidth={1}
      />

      {hurdleCoords.length >= 2 && (
        <polyline
          points={hurdlePolyline}
          fill="none"
          stroke="#8B95A7"
          strokeWidth={1.25}
          strokeDasharray="4 4"
        />
      )}

      {areaPoints && <polygon points={areaPoints} fill="url(#mtmNavFill)" />}

      {navCoords.length >= 2 && (
        <polyline
          points={navPolyline}
          fill="none"
          stroke={lineColor}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {lastCoord && (
        <circle cx={lastCoord.x} cy={lastCoord.y} r={4} fill={lineColor} />
      )}
    </svg>
  );
}
