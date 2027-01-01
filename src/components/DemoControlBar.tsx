import { Pause, Play, RotateCcw, StepForward, FlaskConical } from 'lucide-react';
import type { DemoScenarioState } from '../shared/types';
import { api } from '../lib/api';

interface DemoControlBarProps {
  demoScenario: DemoScenarioState;
  onUpdated: () => void;
  onExitDemo: () => void;
}

const SCENARIOS = [
  { id: 'normal', label: 'Normal Baseline' },
  { id: 'rising_warning', label: 'Rising (Warning)' },
  { id: 'flash_flood_danger', label: 'Flash Flood (Danger)' },
  { id: 'gps_lost', label: 'GPS Signal Lost' },
  { id: 'sensor_offline', label: 'Sensor Offline' },
  { id: 'ultrasonic_only', label: 'Ultrasonic Only (No Velocity)' },
];

export function DemoControlBar({
  demoScenario,
  onUpdated,
  onExitDemo,
}: DemoControlBarProps) {
  const handleScenario = async (scenario: string) => {
    await api.setDemoScenario(scenario, demoScenario.isPlaying);
    onUpdated();
  };

  const handleTogglePlay = async () => {
    await api.setDemoScenario(demoScenario.activeScenario, !demoScenario.isPlaying);
    onUpdated();
  };

  const handleStep = async () => {
    await api.stepDemo();
    onUpdated();
  };

  const handleReset = async () => {
    await api.resetDemo();
    onUpdated();
  };

  return (
    <div className="border-b border-[#eab308]/40 bg-[#eab308]/10 px-4 py-2.5 lg:px-6">
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-start gap-2.5 text-xs text-[#fde68a]">
          <FlaskConical size={15} className="mt-0.5 shrink-0 text-[#eab308]" aria-hidden="true" />
          <div>
            <span className="font-semibold text-[#facc15]">DEMO MODE ACTIVE</span>
            <span className="mx-2 text-[#eab308]/60">·</span>
            <span>
              Isolated test readings only — separated from Firebase live data. External emergency
              notifications are strictly disabled.
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="demo-scenario-select" className="sr-only">
            Demo scenario
          </label>
          <select
            id="demo-scenario-select"
            value={demoScenario.activeScenario}
            onChange={(e) => void handleScenario(e.target.value)}
            className="rounded border border-[#eab308]/40 bg-[#080f1c] px-2.5 py-1.5 text-xs text-[#f1f5f9] focus:border-[#eab308] focus:outline-none"
          >
            {SCENARIOS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleTogglePlay()}
            className="inline-flex items-center gap-1.5 rounded border border-[#293d5f] bg-[#0d1626] px-2.5 py-1.5 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] whitespace-nowrap shrink-0"
          >
            {demoScenario.isPlaying ? <Pause size={13} /> : <Play size={13} />}
            <span>{demoScenario.isPlaying ? 'Pause' : 'Auto-Step'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleStep()}
            className="inline-flex items-center gap-1.5 rounded border border-[#293d5f] bg-[#0d1626] px-2.5 py-1.5 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] whitespace-nowrap shrink-0"
          >
            <StepForward size={13} />
            <span>Next Reading</span>
          </button>

          <button
            type="button"
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 rounded border border-[#293d5f] bg-[#0d1626] px-2.5 py-1.5 text-xs font-medium text-[#cbd5e1] hover:bg-[#172641] whitespace-nowrap shrink-0"
            title="Reset demo readings and demo alerts"
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={onExitDemo}
            className="rounded border border-[#eab308]/50 bg-[#0d1626] px-2.5 py-1.5 text-xs font-medium text-[#fde68a] hover:bg-[#172641] whitespace-nowrap shrink-0"
          >
            Return to Live
          </button>
        </div>
      </div>
    </div>
  );
}
