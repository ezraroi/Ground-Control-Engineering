// apps/web/src/components/shared/Sparkline.tsx
// V2 Sparkline - Simple SVG line chart for Flight Hours visualization

import { useMemo } from 'react';
import { cn } from '@/lib/utils';

interface SparklineProps {
  /** Data points (Flight Hours or scores) */
  data: number[];
  /** Width in pixels */
  width?: number;
  /** Height in pixels */
  height?: number;
  /** Stroke color (CSS color or HSL variable) */
  strokeColor?: string;
  /** Stroke width */
  strokeWidth?: number;
  /** Show dot on last point */
  showEndDot?: boolean;
  /** Show area fill under line */
  showFill?: boolean;
  /** Additional className for container */
  className?: string;
  /** Accessible label */
  label?: string;
}

/**
 * Sparkline component
 * Minimal line chart for inline metrics visualization
 */
export function Sparkline({
  data,
  width = 80,
  height = 24,
  strokeColor = 'hsl(var(--primary))',
  strokeWidth = 1.5,
  showEndDot = true,
  showFill = false,
  className,
  label = 'Trend chart',
}: SparklineProps) {
  const path = useMemo(() => {
    if (data.length < 2) return '';

    const padding = 2;
    const effectiveWidth = width - padding * 2;
    const effectiveHeight = height - padding * 2;

    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1; // Avoid division by zero

    const points = data.map((value, index) => {
      const x = padding + (index / (data.length - 1)) * effectiveWidth;
      const y = padding + effectiveHeight - ((value - min) / range) * effectiveHeight;
      return { x, y };
    });

    // Build SVG path
    const d = points
      .map((point, i) => `${i === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
      .join(' ');

    return d;
  }, [data, width, height]);

  const fillPath = useMemo(() => {
    if (!showFill || data.length < 2 || !path) return '';

    const padding = 2;
    const effectiveWidth = width - padding * 2;

    // Close the path for fill
    return `${path} L ${(padding + effectiveWidth).toFixed(1)} ${(height - padding).toFixed(1)} L ${padding.toFixed(1)} ${(height - padding).toFixed(1)} Z`;
  }, [showFill, data, width, height, path]);

  const lastPoint = useMemo(() => {
    if (data.length < 2) return null;

    const padding = 2;
    const effectiveWidth = width - padding * 2;
    const effectiveHeight = height - padding * 2;

    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;

    const lastValue = data[data.length - 1];
    const x = padding + effectiveWidth;
    const y = padding + effectiveHeight - ((lastValue - min) / range) * effectiveHeight;

    return { x, y };
  }, [data, width, height]);

  if (data.length < 2) {
    // Show placeholder for insufficient data
    return (
      <div
        className={cn('flex items-center justify-center text-muted-foreground text-xs', className)}
        style={{ width, height }}
      >
        —
      </div>
    );
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={label}
    >
      {/* Fill area */}
      {showFill && fillPath && (
        <path
          d={fillPath}
          fill={strokeColor}
          fillOpacity={0.1}
        />
      )}

      {/* Line */}
      <path
        d={path}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* End dot */}
      {showEndDot && lastPoint && (
        <circle
          cx={lastPoint.x}
          cy={lastPoint.y}
          r={2.5}
          fill={strokeColor}
        />
      )}
    </svg>
  );
}

export default Sparkline;
