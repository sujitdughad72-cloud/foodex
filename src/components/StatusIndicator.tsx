import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  WifiOff,
  HelpCircle,
} from 'lucide-react';
import type { FloodRiskState } from '../shared/types';
import { getRiskTextClass } from '../lib/format';

interface StatusIndicatorProps {
  state: FloodRiskState;
  size?: 'sm' | 'lg';
}

export function StatusIndicator({ state, size = 'sm' }: StatusIndicatorProps) {
  const colorClass = getRiskTextClass(state);
  const iconSize = size === 'lg' ? 20 : 15;

  const renderIcon = () => {
    switch (state) {
      case 'NORMAL':
        return <CheckCircle2 size={iconSize} className={colorClass} aria-hidden="true" />;
      case 'WARNING':
        return <AlertTriangle size={iconSize} className={colorClass} aria-hidden="true" />;
      case 'DANGER':
        return <AlertOctagon size={iconSize} className={colorClass} aria-hidden="true" />;
      case 'SENSOR OFFLINE':
        return <WifiOff size={iconSize} className={colorClass} aria-hidden="true" />;
      case 'DATA UNAVAILABLE':
      default:
        return <HelpCircle size={iconSize} className={colorClass} aria-hidden="true" />;
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-2 font-semibold whitespace-nowrap ${colorClass} ${
        size === 'lg' ? 'text-lg tracking-wide' : 'text-xs tracking-wide'
      }`}
    >
      {renderIcon()}
      <span>{state}</span>
    </span>
  );
}
