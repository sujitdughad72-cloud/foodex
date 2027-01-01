import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-[#eab308]/50 bg-[#0d1626] px-3.5 py-2 text-xs font-medium text-[#fde68a] shadow-lg"
    >
      <WifiOff size={14} className="text-[#eab308]" aria-hidden="true" />
      <span>Offline Mode — Showing cached interface. Live sensor updates paused.</span>
    </div>
  );
}
