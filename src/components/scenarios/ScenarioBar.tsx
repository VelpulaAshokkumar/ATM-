import React from 'react';
import { DemoScenario } from '../../types/atm.js';
import { Camera, CheckCircle2, UserX, ShieldAlert, Users, EyeOff, Sparkles } from 'lucide-react';

interface ScenarioBarProps {
  currentScenario: DemoScenario;
  onSelectScenario: (scenario: DemoScenario) => void;
  isWebcamActive: boolean;
  onResetSession: () => void;
}

export const ScenarioBar: React.FC<ScenarioBarProps> = ({
  currentScenario,
  onSelectScenario,
  isWebcamActive,
  onResetSession,
}) => {
  const scenarios: { id: DemoScenario; label: string; icon: React.ReactNode; desc: string; type: 'pass' | 'fail' | 'real' }[] = [
    {
      id: 'REAL_WEBCAM',
      label: 'Live Camera',
      icon: <Camera className="w-4 h-4" />,
      desc: 'Use physical device webcam for live AI face & liveness analysis',
      type: 'real',
    },
    {
      id: 'GENUINE_USER',
      label: 'Demo 1: Genuine User',
      icon: <CheckCircle2 className="w-4 h-4" />,
      desc: 'Face centered + Liveness verified -> PIN unlocked',
      type: 'pass',
    },
    {
      id: 'NO_FACE',
      label: 'Demo 2: No Face',
      icon: <UserX className="w-4 h-4" />,
      desc: 'Empty frame -> Prompts user to face camera, PIN locked',
      type: 'fail',
    },
    {
      id: 'FACE_COVERED',
      label: 'Demo 3: Face Covered',
      icon: <EyeOff className="w-4 h-4" />,
      desc: 'Mask or heavy occlusion -> Visibility insufficient, Denied',
      type: 'fail',
    },
    {
      id: 'SPOOF',
      label: 'Demo 4: Fake Photo / Spoof',
      icon: <ShieldAlert className="w-4 h-4" />,
      desc: 'Printed photo or screen replay -> Spoof detected, Blocked & Alerted',
      type: 'fail',
    },
    {
      id: 'MULTIPLE_FACES',
      label: 'Demo 5: Multiple Faces',
      icon: <Users className="w-4 h-4" />,
      desc: 'Shoulder surfing attempt -> Prompts only cardholder, PIN locked',
      type: 'fail',
    },
    {
      id: 'CAMERA_BLOCKED',
      label: 'Demo 6: Camera Blocked',
      icon: <EyeOff className="w-4 h-4" />,
      desc: 'Sensor obstruction -> Security failure, PIN locked',
      type: 'fail',
    },
  ];

  return (
    <div className="w-full bg-slate-900 border-b border-slate-800 text-slate-200 px-4 py-3 shadow-md">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-blue-600/20 border border-blue-500/30 rounded text-blue-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-400">
              Academic Security Evaluation Suite
            </div>
            <div className="text-xs text-slate-400">
              Test Pre-PIN AI Verification against all mandatory evaluation scenarios
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {scenarios.map((sc) => {
            const isActive = currentScenario === sc.id;
            let badgeColor = 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-800';
            if (isActive) {
              if (sc.type === 'pass') badgeColor = 'border-emerald-500 bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-500';
              else if (sc.type === 'fail') badgeColor = 'border-rose-500 bg-rose-950/80 text-rose-300 ring-1 ring-rose-500';
              else badgeColor = 'border-blue-500 bg-blue-950/80 text-blue-300 ring-1 ring-blue-500';
            }

            return (
              <button
                key={sc.id}
                onClick={() => {
                  onSelectScenario(sc.id);
                  onResetSession();
                }}
                title={sc.desc}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border transition-all whitespace-nowrap cursor-pointer ${badgeColor}`}
              >
                {sc.icon}
                <span>{sc.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
