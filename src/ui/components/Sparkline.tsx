import type { ChangeDirection } from '../format';

interface SparklineProps {
  readonly values: readonly number[];
  readonly direction?: ChangeDirection;
  readonly width?: number;
  readonly height?: number;
}

function getSliceDirection(slice: readonly number[]): ChangeDirection {
  if (slice.length < 2) {
    return 'flat';
  }
  const first = slice[0]!;
  const last = slice[slice.length - 1]!;
  if (last > first) {
    return 'positive';
  }
  if (last < first) {
    return 'negative';
  }
  return 'flat';
}

export function Sparkline({
  values,
  direction,
  width = 52,
  height = 24,
}: SparklineProps) {
  if (values.length < 2) {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        fill="none"
        aria-hidden="true"
        data-direction="flat"
        className="shrink-0"
      >
        <line
          x1={2}
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke="#8B95A7"
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const slice = values.slice(-14);
  const resolvedDirection = direction ?? getSliceDirection(slice);
  const stroke =
    resolvedDirection === 'positive'
      ? '#22C55E'
      : resolvedDirection === 'negative'
        ? '#F43F5E'
        : '#8B95A7';
  const minVal = Math.min(...slice);
  const maxVal = Math.max(...slice);
  const range = maxVal - minVal;
  const padX = 2;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = slice
    .map((val, idx) => {
      const x = padX + (idx / (slice.length - 1)) * innerW;
      const y =
        range === 0
          ? height / 2
          : padY + innerH - ((val - minVal) / range) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
      data-direction={resolvedDirection}
      className="shrink-0"
    >
      <polyline
        points={points}
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
