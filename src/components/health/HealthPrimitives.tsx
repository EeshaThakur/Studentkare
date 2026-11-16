import React, { useId } from 'react';
import '@/design-system/theme';

export function TrendChart({ values, color, label, compact = false, activeIndex }: {
  values: number[]; color: string; label: string; compact?: boolean; activeIndex?: number;
}) {
  const id = useId().replace(/:/g, '');
  const width = 600;
  const height = compact ? 90 : 200;
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const points = values.map((value, index) => [
    8 + index / Math.max(values.length - 1, 1) * (width - 16),
    height - 20 - ((value - min) / range) * (height - 45),
  ]);
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x},${y}`).join(' ');
  const activePoint = activeIndex === undefined ? undefined : points[Math.max(0, Math.min(activeIndex, points.length - 1))];
  return (
    <svg className={`health-trend ${compact ? 'is-compact' : ''}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} preserveAspectRatio="none">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".2" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {!compact && [35, 85, 135, 185].map(y => <line key={y} x1="0" y1={y} x2={width} y2={y} stroke="currentColor" strokeOpacity=".08" strokeDasharray="4 7" />)}
      <path d={`${line} L${width - 8},${height} L8,${height} Z`} fill={`url(#${id})`} />
      <path className="health-chart-line" d={line} fill="none" stroke={color} strokeWidth={compact ? 3 : 2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" pathLength="1" />
      {activePoint && <g aria-hidden="true"><line x1={activePoint[0]} x2={activePoint[0]} y1="8" y2={height - 2} stroke={color} strokeOpacity=".35" strokeDasharray="3 5" /><circle cx={activePoint[0]} cy={activePoint[1]} r="5" fill="white" stroke={color} strokeWidth="2" /></g>}
    </svg>
  );
}
