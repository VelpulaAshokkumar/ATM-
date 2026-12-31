import React, { useState } from 'react';
import { SimpleATM } from './components/atm/SimpleATM.js';
import { AdminDashboard } from './components/admin/AdminDashboard.js';
import { ATMTerminal } from './components/atm/ATMTerminal.js';
import { ScenarioBar } from './components/scenarios/ScenarioBar.js';
import { DemoScenario } from './types/atm.js';
import { ShieldCheck, ShieldAlert, Sparkles, MonitorSmartphone } from 'lucide-react';

export default function App() {
  const [view, setView] = useState<'atm' | 'scenarios' | 'admin'>('atm');
  const [currentScenario, setCurrentScenario] = useState<DemoScenario>('REAL_WEBCAM');
  const [scenarioResetKey, setScenarioResetKey] = useState(0);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const handleSessionUpdated = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 flex flex-col font-sans">
      {/* Clean, Light Bank Top Bar */}
      <header className="w-full bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between sticky top-0 z-30 shadow-xs flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <span>APEX BANK</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                AI Smart ATM
              </span>
            </div>
          </div>
        </div>

        {/* View Switcher: ATM Kiosk, Testing Lab, and Bank Admin */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
          <button
            onClick={() => setView('atm')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              view === 'atm'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            <span>ATM Kiosk</span>
          </button>

          <button
            onClick={() => setView('scenarios')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              view === 'scenarios'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Test Scenarios Lab</span>
          </button>

          <button
            onClick={() => setView('admin')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              view === 'admin'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-blue-500" />
            <span>Bank Admin & SOC</span>
          </button>
        </div>
      </header>

      {/* Scenario Bar when in Scenarios Lab */}
      {view === 'scenarios' && (
        <ScenarioBar
          currentScenario={currentScenario}
          onSelectScenario={(s) => setCurrentScenario(s)}
          isWebcamActive={currentScenario === 'REAL_WEBCAM'}
          onResetSession={() => setScenarioResetKey((k) => k + 1)}
        />
      )}

      {/* Main Screen Container */}
      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 md:p-8">
        {view === 'atm' && (
          <div className="w-full flex justify-center">
            <SimpleATM
              onSessionUpdated={handleSessionUpdated}
              onOpenAdmin={() => setView('admin')}
            />
          </div>
        )}

        {view === 'scenarios' && (
          <div className="w-full flex justify-center">
            <ATMTerminal
              key={scenarioResetKey}
              currentScenario={currentScenario}
              onSecurityEventOccurred={handleSessionUpdated}
              onTransactionOccurred={handleSessionUpdated}
            />
          </div>
        )}

        {view === 'admin' && (
          <div className="w-full">
            <AdminDashboard
              onReturnToATM={() => setView('atm')}
              refreshTrigger={refreshTrigger}
            />
          </div>
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="w-full bg-white border-t border-slate-200 px-6 py-3 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2">
        <div className="text-[11px]">
          Apex Bank Smart ATM · Pre-PIN OpenCV & MediaPipe Biometric Gate Architecture
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Terminal ID: ATM001 · Online
        </div>
      </footer>
    </div>
  );
}
