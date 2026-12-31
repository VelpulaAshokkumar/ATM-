import React, { useState, useEffect, useRef } from 'react';
import { ATMState, DemoScenario, SecurityState, CustomerSessionData } from '../../types/atm.js';
import { cameraVision } from '../../services/cameraVision.js';
import { sound } from '../../utils/audio.js';
import { 
  Camera, 
  CreditCard, 
  Lock, 
  ShieldCheck, 
  ShieldAlert, 
  AlertCircle, 
  CheckCircle2, 
  ArrowRight, 
  RotateCcw, 
  Banknote, 
  FileText, 
  KeyRound, 
  Eye, 
  Shield, 
  X,
  Sparkles,
  HelpCircle,
  Hash
} from 'lucide-react';

interface ATMTerminalProps {
  currentScenario: DemoScenario;
  onSecurityEventOccurred?: () => void;
  onTransactionOccurred?: () => void;
}

export const ATMTerminal: React.FC<ATMTerminalProps> = ({
  currentScenario,
  onSecurityEventOccurred,
  onTransactionOccurred,
}) => {
  // ATM State Machine
  const [atmState, setAtmState] = useState<ATMState>('IDLE');
  const [session, setSession] = useState<CustomerSessionData | null>(null);

  // Security Evaluation State
  const [securityState, setSecurityState] = useState<SecurityState>({
    faceStatus: 'NO_FACE',
    visibilityStatus: 'CLEAR',
    livenessStatus: 'PENDING',
    spoofStatus: 'NO_SPOOF',
    finalDecision: 'RETRY',
    riskLevel: 'LOW',
    confidenceScore: 0,
    userGuidanceMessage: 'Please look directly at the camera.',
    reasons: [],
  });

  // PIN Entry
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [scrambleKeypad, setScrambleKeypad] = useState(false);

  // Cash Withdrawal
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [withdrawLoading, setWithdrawLoading] = useState(false);
  const [lastTxn, setLastTxn] = useState<any>(null);

  // Camera Refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [webcamReady, setWebcamReady] = useState(false);
  const scanIntervalRef = useRef<number | null>(null);

  // Fast cash amounts
  const FAST_AMOUNTS = [500, 1000, 2000, 5000, 10000];

  // Keypad keys (with scramble support for security)
  const [keypadOrder, setKeypadOrder] = useState(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLEAR', '0', 'ENTER']);

  useEffect(() => {
    if (scrambleKeypad) {
      const numbers = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
      for (let i = numbers.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
      }
      setKeypadOrder([
        numbers[0], numbers[1], numbers[2],
        numbers[3], numbers[4], numbers[5],
        numbers[6], numbers[7], numbers[8],
        'CLEAR', numbers[9], 'ENTER',
      ]);
    } else {
      setKeypadOrder(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLEAR', '0', 'ENTER']);
    }
  }, [scrambleKeypad, atmState]);

  // Physical Keyboard Listener for PIN
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (atmState !== 'PIN_ENTRY') return;

      if (/^[0-9]$/.test(e.key)) {
        handleKeypadPress(e.key);
      } else if (e.key === 'Backspace') {
        handleKeypadPress('CLEAR');
      } else if (e.key === 'Enter') {
        handleKeypadPress('ENTER');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [atmState, pin]);

  // Stop camera on unmount
  useEffect(() => {
    return () => {
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
      cameraVision.stop();
    };
  }, []);

  // ----------------------------------------------------
  // STEP 1 & 2: Insert Card & Start ATM Session
  // ----------------------------------------------------
  const handleInsertCard = async (cardNumber = '4532789123454829') => {
    sound.playCardInsert();
    setAtmState('CARD_INSERTED');
    setPin('');
    setPinError('');

    try {
      const res = await fetch('/api/card/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardNumber }),
      });

      if (!res.ok) {
        const err = await res.json();
        alert(err.error || 'Card insertion failed');
        setAtmState('IDLE');
        return;
      }

      const data = await res.json();
      setSession({
        sessionId: data.sessionId,
        customerName: data.customerName,
        accountNumberMasked: data.accountNumberMasked,
        cardReference: data.cardReference,
        atmId: data.atmId,
      });

      // CARD_DETECTED immediately triggers AI_SECURITY_GATE
      setAtmState('AI_SECURITY_SCANNING');
      startSecurityScanning(data.sessionId);
    } catch (err) {
      console.error('Session start error', err);
      setAtmState('IDLE');
    }
  };

  // ----------------------------------------------------
  // STEP 3-8: AI Security Gate Scanning Pipeline
  // ----------------------------------------------------
  const startSecurityScanning = async (sessionId: string) => {
    if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);

    // Initialize physical camera if in REAL_WEBCAM mode
    if (currentScenario === 'REAL_WEBCAM' && videoRef.current) {
      const ok = await cameraVision.initialize(videoRef.current);
      setWebcamReady(ok);
    }

    let ticks = 0;
    scanIntervalRef.current = window.setInterval(async () => {
      ticks++;
      try {
        const frameMetrics = cameraVision.analyzeFrame(currentScenario);

        const res = await fetch('/api/security/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            frameMetrics,
          }),
        });

        if (!res.ok) return;

        const evalResult: SecurityState = await res.json();
        setSecurityState(evalResult);

        // DECISION 1: VERIFIED -> Unlock PIN Authentication!
        if (evalResult.finalDecision === 'VERIFIED') {
          if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
          sound.playSuccessChime();
          onSecurityEventOccurred?.();
          setTimeout(() => {
            setAtmState('PIN_ENTRY');
          }, 1200);
          return;
        }

        // DECISION 2: DENIED -> Block access completely!
        if (evalResult.finalDecision === 'DENIED') {
          if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
          sound.playSecurityAlert();
          onSecurityEventOccurred?.();
          setAtmState('SECURITY_DENIED');
          return;
        }

        // DECISION 3: RETRY -> Stay in scanning gate, update guidance message
        // Continues looping
      } catch (err) {
        console.error('Frame analysis error', err);
      }
    }, 900);
  };

  // ----------------------------------------------------
  // STEP 9: PIN Authentication
  // ----------------------------------------------------
  const handleKeypadPress = (val: string) => {
    sound.playKeyBeep();
    if (val === 'CLEAR') {
      setPin((prev) => prev.slice(0, -1));
      setPinError('');
    } else if (val === 'ENTER') {
      submitPin();
    } else if (pin.length < 4) {
      setPin((prev) => prev + val);
      setPinError('');
    }
  };

  const submitPin = async () => {
    if (pin.length !== 4) {
      setPinError('Please enter a 4-digit PIN');
      return;
    }

    if (!session) return;

    setPinSubmitting(true);
    setPinError('');

    try {
      const res = await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.sessionId,
          pin,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        sound.playSecurityAlert();
        setPinError(data.error || 'Incorrect PIN');
        setPin('');
        if (data.locked) {
          setAtmState('SECURITY_DENIED');
        }
        return;
      }

      // PIN Verified -> Main Menu
      sound.playSuccessChime();
      setSession((prev) => (prev ? { ...prev, balance: data.balance } : null));
      setAtmState('MAIN_MENU');
    } catch (err) {
      setPinError('Connection error verifying PIN');
    } finally {
      setPinSubmitting(false);
    }
  };

  // ----------------------------------------------------
  // STEP 10-13: Cash Withdrawal & Dispense
  // ----------------------------------------------------
  const handleConfirmWithdraw = async (amount: number) => {
    if (!session) return;
    setWithdrawLoading(true);

    try {
      const res = await fetch('/api/transactions/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.sessionId,
          amount,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        sound.playSecurityAlert();
        alert(data.error || 'Withdrawal failed');
        setWithdrawLoading(false);
        return;
      }

      // Dispense sequence with sound effect
      setAtmState('DISPENSING_CASH');
      sound.playCashDispenser();
      setLastTxn(data.transaction);
      setSession((prev) => (prev ? { ...prev, balance: data.balanceAfter } : null));
      onTransactionOccurred?.();

      setTimeout(() => {
        setAtmState('TRANSACTION_SUCCESS');
        setWithdrawLoading(false);
      }, 2500);
    } catch (err) {
      alert('Withdrawal error');
      setWithdrawLoading(false);
    }
  };

  // Reset Session
  const handleEjectCard = () => {
    sound.playCardInsert();
    if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
    cameraVision.stop();
    setAtmState('IDLE');
    setSession(null);
    setPin('');
    setPinError('');
    setSelectedAmount(null);
    setLastTxn(null);
  };

  // When scenario prop changes, reset to IDLE and trigger fresh evaluation
  useEffect(() => {
    handleEjectCard();
  }, [currentScenario]);

  return (
    <div className="w-full max-w-4xl mx-auto bg-slate-900 border-4 border-slate-700 rounded-3xl shadow-2xl overflow-hidden text-slate-100 flex flex-col">
      {/* ATM Top Facia with Bank Branding & Surveillance Camera */}
      <div className="bg-slate-950 px-6 py-4 border-b-2 border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white font-bold shadow-md">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white flex items-center gap-1.5">
              <span>APEX NATIONAL BANK</span>
              <span className="text-[10px] bg-blue-500/20 text-blue-300 font-mono px-1.5 py-0.5 rounded border border-blue-500/30">
                AI SMART ATM
              </span>
            </div>
            <div className="text-xs text-slate-400 font-mono">
              Terminal: ATM-DEL-0042 · Live Optical Biometrics
            </div>
          </div>
        </div>

        {/* Physical Camera Lens Unit with Biometric Status Ring */}
        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <div className="text-[10px] font-mono text-slate-400 uppercase">Optical Sensor</div>
            <div className="text-xs font-semibold text-slate-200">
              {atmState === 'AI_SECURITY_SCANNING'
                ? 'AI Gate Active'
                : atmState === 'SECURITY_DENIED'
                ? 'Threat Blocked'
                : 'Standby Ready'}
            </div>
          </div>
          <div className="relative p-2 bg-slate-900 border-2 border-slate-700 rounded-full shadow-inner flex items-center justify-center">
            <div
              className={`w-4 h-4 rounded-full transition-colors ${
                atmState === 'AI_SECURITY_SCANNING'
                  ? 'bg-blue-500 animate-pulse ring-4 ring-blue-500/30'
                  : atmState === 'SECURITY_DENIED'
                  ? 'bg-rose-500 ring-4 ring-rose-500/30'
                  : atmState === 'SECURITY_VERIFIED' || atmState === 'PIN_ENTRY' || atmState === 'MAIN_MENU'
                  ? 'bg-emerald-500 ring-4 ring-emerald-500/30'
                  : 'bg-slate-600'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Progress Flow Indicator (Cardinal Architectural Sequence) */}
      <div className="bg-slate-900/90 border-b border-slate-800 px-6 py-2.5 flex items-center justify-between text-xs font-mono">
        <div className="flex items-center gap-1 sm:gap-2">
          <span className={`font-semibold ${session ? 'text-emerald-400' : 'text-blue-400'}`}>
            1. CARD
          </span>
          <span className="text-slate-600">→</span>
          <span
            className={`font-semibold ${
              atmState === 'AI_SECURITY_SCANNING'
                ? 'text-blue-400 animate-pulse'
                : atmState === 'SECURITY_DENIED'
                ? 'text-rose-400 font-bold'
                : session && atmState !== 'IDLE' && atmState !== 'CARD_INSERTED'
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            2. AI SECURITY GATE
          </span>
          <span className="text-slate-600">→</span>
          <span
            className={`font-semibold ${
              atmState === 'PIN_ENTRY'
                ? 'text-blue-400 animate-pulse'
                : ['MAIN_MENU', 'WITHDRAW_SELECT', 'WITHDRAW_CONFIRM', 'DISPENSING_CASH', 'TRANSACTION_SUCCESS'].includes(atmState)
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            3. PIN AUTH
          </span>
          <span className="text-slate-600">→</span>
          <span
            className={`font-semibold ${
              ['MAIN_MENU', 'WITHDRAW_SELECT', 'WITHDRAW_CONFIRM', 'DISPENSING_CASH', 'TRANSACTION_SUCCESS'].includes(atmState)
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            4. TRANSACTION
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 text-slate-400">
          <span className="text-[11px]">Security Mode:</span>
          <span className="text-white font-semibold">
            {currentScenario === 'REAL_WEBCAM' ? 'Physical Webcam' : currentScenario}
          </span>
        </div>
      </div>

      {/* Main ATM Interactive Kiosk Screen (Deep Bezel Casing) */}
      <div className="p-4 sm:p-6 bg-slate-950 flex-1 flex flex-col justify-center min-h-[460px]">
        {/* ============================================================ */}
        {/* STATE 1: IDLE / WELCOME SCREEN                               */}
        {/* ============================================================ */}
        {atmState === 'IDLE' && (
          <div className="max-w-md mx-auto text-center space-y-6 py-6">
            <div className="inline-flex p-4 bg-blue-950/60 border border-blue-800/80 rounded-2xl text-blue-400 shadow-inner">
              <CreditCard className="w-12 h-12" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-white tracking-tight">
                Welcome to Smart ATM
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Equipped with real-time AI optical face verification and liveness fraud prevention.
              </p>
            </div>

            {/* Quick Card Insertion Simulator */}
            <div className="p-5 bg-slate-900 border border-slate-800 rounded-2xl space-y-4 shadow-lg text-left">
              <div className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>INSERT ATM CARD TO BEGIN</span>
                <span className="text-[10px] text-emerald-400 font-mono">EMV CHIP READY</span>
              </div>

              <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-7 bg-amber-600/30 border border-amber-500/50 rounded flex items-center justify-center">
                    <div className="w-4 h-3 border border-amber-400/80 rounded-sm grid grid-cols-2 gap-0.5 p-0.5">
                      <div className="bg-amber-400/60 rounded-sm"></div>
                      <div className="bg-amber-400/60 rounded-sm"></div>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">Aditya Sharma</div>
                    <div className="text-[11px] font-mono text-slate-400">**** **** **** 4829</div>
                  </div>
                </div>
                <button
                  onClick={() => handleInsertCard('4532789123454829')}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 shadow cursor-pointer"
                >
                  <span>Insert Card</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Secondary Demo Card */}
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-7 bg-slate-800 border border-slate-700 rounded flex items-center justify-center">
                    <CreditCard className="w-4 h-4 text-slate-400" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">Priya Narayanan</div>
                    <div className="text-[11px] font-mono text-slate-400">**** **** **** 1234</div>
                  </div>
                </div>
                <button
                  onClick={() => handleInsertCard('5424981276341234')}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium border border-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <span>Insert Card</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-500 font-mono">
              Note: AI Security Gate verifies identity before PIN entry is permitted.
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE 2 & 3: AI SECURITY GATE (PRE-PIN VERIFICATION)          */}
        {/* ============================================================ */}
        {atmState === 'AI_SECURITY_SCANNING' && (
          <div className="max-w-xl mx-auto w-full space-y-4">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-400 bg-blue-950/60 px-2.5 py-1 rounded-full border border-blue-800">
                <Camera className="w-3 h-3 animate-pulse" />
                AI SECURITY GATE: ACTIVATED
              </div>
              <h3 className="text-lg font-bold text-white">
                Biometric Facial & Liveness Verification
              </h3>
              <p className="text-xs text-slate-400">
                Security verification is strictly required before PIN authentication.
              </p>
            </div>

            {/* Video / Camera Feed Box with Biometric Reticle HUD */}
            <div className="relative rounded-2xl overflow-hidden border-2 border-slate-700 bg-black aspect-video flex items-center justify-center shadow-2xl">
              {/* Hidden or Active Video Element */}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${currentScenario === 'REAL_WEBCAM' ? 'block' : 'hidden'}`}
              />

              {/* Simulation Visual Feed when not using Physical Webcam */}
              {currentScenario !== 'REAL_WEBCAM' && (
                <div className="w-full h-full bg-gradient-to-b from-slate-900 via-slate-950 to-black flex flex-col items-center justify-center p-6 text-center relative">
                  {currentScenario === 'CAMERA_BLOCKED' ? (
                    <div className="text-rose-400 space-y-2">
                      <div className="w-16 h-16 bg-rose-950/80 border border-rose-800 rounded-full flex items-center justify-center mx-auto">
                        <AlertCircle className="w-8 h-8" />
                      </div>
                      <div className="text-sm font-bold font-mono">OPTICAL SENSOR OBSTRUCTED</div>
                      <div className="text-xs text-slate-400">Zero light detected on camera sensor</div>
                    </div>
                  ) : currentScenario === 'NO_FACE' ? (
                    <div className="text-amber-400 space-y-2">
                      <div className="w-16 h-16 bg-amber-950/80 border border-amber-800 rounded-full flex items-center justify-center mx-auto">
                        <Camera className="w-8 h-8 text-amber-400" />
                      </div>
                      <div className="text-sm font-bold font-mono">FRAME EMPTY</div>
                      <div className="text-xs text-slate-400">No cardholder face detected in view</div>
                    </div>
                  ) : currentScenario === 'SPOOF' ? (
                    <div className="text-rose-400 space-y-2">
                      <div className="w-16 h-16 bg-rose-950/80 border border-rose-800 rounded-full flex items-center justify-center mx-auto">
                        <ShieldAlert className="w-8 h-8 text-rose-400" />
                      </div>
                      <div className="text-sm font-bold font-mono">PRESENTATION ATTACK DETECTED</div>
                      <div className="text-xs text-slate-400">Synthetic display / photo print artifact</div>
                    </div>
                  ) : currentScenario === 'MULTIPLE_FACES' ? (
                    <div className="text-amber-400 space-y-2">
                      <div className="w-16 h-16 bg-amber-950/80 border border-amber-800 rounded-full flex items-center justify-center mx-auto">
                        <AlertCircle className="w-8 h-8 text-amber-400" />
                      </div>
                      <div className="text-sm font-bold font-mono">MULTIPLE PERSONS DETECTED</div>
                      <div className="text-xs text-slate-400">2 faces observed in front of terminal</div>
                    </div>
                  ) : (
                    <div className="text-blue-400 space-y-2">
                      <div className="w-20 h-24 border-2 border-dashed border-blue-400/70 rounded-full flex items-center justify-center mx-auto relative animate-pulse">
                        <div className="w-3 h-3 bg-blue-400/80 rounded-full absolute top-7 left-4"></div>
                        <div className="w-3 h-3 bg-blue-400/80 rounded-full absolute top-7 right-4"></div>
                        <div className="w-6 h-1 bg-blue-400/60 rounded-full absolute bottom-7"></div>
                      </div>
                      <div className="text-xs font-mono text-blue-300">Biometric Landmark Tracker</div>
                    </div>
                  )}
                </div>
              )}

              {/* HUD Facial Alignment Guide Oval */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div
                  className={`w-48 h-60 border-2 rounded-full transition-all duration-300 ${
                    securityState.finalDecision === 'VERIFIED'
                      ? 'border-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.4)]'
                      : securityState.finalDecision === 'DENIED'
                      ? 'border-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.4)]'
                      : 'border-blue-500/60 border-dashed animate-pulse'
                  }`}
                />
              </div>

              {/* HUD Corner Scanning Brackets */}
              <div className="absolute top-3 left-3 w-6 h-6 border-t-2 border-l-2 border-blue-400 pointer-events-none"></div>
              <div className="absolute top-3 right-3 w-6 h-6 border-t-2 border-r-2 border-blue-400 pointer-events-none"></div>
              <div className="absolute bottom-3 left-3 w-6 h-6 border-b-2 border-l-2 border-blue-400 pointer-events-none"></div>
              <div className="absolute bottom-3 right-3 w-6 h-6 border-b-2 border-r-2 border-blue-400 pointer-events-none"></div>

              {/* HUD Challenge Banner */}
              <div className="absolute top-3 inset-x-6 flex justify-center">
                <div className="bg-slate-950/85 backdrop-blur border border-slate-700 px-4 py-1.5 rounded-full shadow-lg text-center">
                  <div className="text-xs font-bold text-white tracking-wide">
                    {securityState.userGuidanceMessage}
                  </div>
                </div>
              </div>

              {/* HUD Bottom Status Telemetry */}
              <div className="absolute bottom-3 inset-x-4 flex items-center justify-between text-[11px] font-mono text-slate-300 bg-slate-950/80 backdrop-blur px-3 py-1.5 rounded-lg border border-slate-800">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Face:</span>
                  <span
                    className={`font-semibold ${
                      securityState.faceStatus === 'FACE_ACCEPTABLE'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {securityState.faceStatus}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Liveness:</span>
                  <span
                    className={`font-semibold ${
                      securityState.livenessStatus === 'LIVE'
                        ? 'text-emerald-400'
                        : securityState.livenessStatus === 'FAILED'
                        ? 'text-rose-400'
                        : 'text-blue-400'
                    }`}
                  >
                    {securityState.livenessStatus}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Anti-Spoof:</span>
                  <span
                    className={`font-semibold ${
                      securityState.spoofStatus === 'NO_SPOOF'
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {securityState.spoofStatus}
                  </span>
                </div>
              </div>
            </div>

            {/* Checklist of Security Gate Invariants */}
            <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
              <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                <div className="text-slate-400 text-[10px]">FACE DETECTION</div>
                <div
                  className={`font-semibold mt-0.5 ${
                    securityState.faceStatus === 'FACE_ACCEPTABLE'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                >
                  {securityState.faceStatus === 'FACE_ACCEPTABLE' ? 'PASS ✓' : 'CHECKING...'}
                </div>
              </div>
              <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                <div className="text-slate-400 text-[10px]">LIVENESS CHALLENGE</div>
                <div
                  className={`font-semibold mt-0.5 ${
                    securityState.livenessStatus === 'LIVE'
                      ? 'text-emerald-400'
                      : securityState.livenessStatus === 'FAILED'
                      ? 'text-rose-400'
                      : 'text-blue-400'
                  }`}
                >
                  {securityState.livenessStatus === 'LIVE'
                    ? 'VERIFIED ✓'
                    : securityState.livenessStatus === 'FAILED'
                    ? 'FAILED ✗'
                    : 'INTERACTING...'}
                </div>
              </div>
              <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                <div className="text-slate-400 text-[10px]">ANTI-SPOOF SHIELD</div>
                <div
                  className={`font-semibold mt-0.5 ${
                    securityState.spoofStatus === 'NO_SPOOF'
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {securityState.spoofStatus === 'NO_SPOOF' ? 'PASS ✓' : 'SPOOF CAUGHT ✗'}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span>Card: {session?.cardReference}</span>
              <button
                onClick={handleEjectCard}
                className="text-rose-400 hover:text-rose-300 font-medium underline"
              >
                Cancel Session
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: SECURITY DENIED / ACCESS BLOCKED                      */}
        {/* ============================================================ */}
        {atmState === 'SECURITY_DENIED' && (
          <div className="max-w-md mx-auto text-center space-y-5 py-4">
            <div className="w-16 h-16 bg-rose-950/80 border-2 border-rose-600 rounded-full flex items-center justify-center mx-auto text-rose-500 shadow-xl">
              <ShieldAlert className="w-9 h-9" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-bold text-rose-400">
                SECURITY VERIFICATION FAILED
              </h3>
              <p className="text-sm text-slate-300 font-semibold">
                Transaction cannot continue. ATM access has been blocked.
              </p>
              <div className="p-3 bg-rose-950/40 border border-rose-800/80 rounded-xl text-xs text-rose-200 text-left font-mono">
                <div className="font-bold mb-1 text-rose-300">Security Gate Log:</div>
                <div>{securityState.reasons[0] || 'Mandatory security checks failed.'}</div>
                <div className="mt-2 text-[10px] text-slate-400">
                  Forensic snapshot preserved · Incident transmitted to Bank Fraud Unit
                </div>
              </div>
            </div>

            <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-400">
              A real-time fraud alert has been dispatched to the registered cardholder's mobile device.
            </div>

            <div className="pt-2">
              <button
                onClick={handleEjectCard}
                className="px-6 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold border border-slate-700 transition-colors shadow"
              >
                Eject Card & Return to Home
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: PIN ENTRY (STRICTLY UNLOCKED AFTER SECURITY VERIFIED)  */}
        {/* ============================================================ */}
        {atmState === 'PIN_ENTRY' && (
          <div className="max-w-sm mx-auto w-full space-y-4">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400 bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                SECURITY VERIFIED: PASS
              </div>
              <h3 className="text-lg font-bold text-white">Please Enter Your PIN</h3>
              <p className="text-xs text-slate-400">
                {session?.customerName} · {session?.cardReference}
              </p>
            </div>

            {/* PIN Display Asterisks */}
            <div className="p-3 bg-slate-900 border-2 border-slate-700 rounded-2xl flex justify-center items-center gap-3">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center text-lg font-bold font-mono transition-all ${
                    idx < pin.length
                      ? 'border-blue-500 bg-blue-950 text-blue-300 shadow'
                      : 'border-slate-800 bg-slate-950 text-slate-600'
                  }`}
                >
                  {idx < pin.length ? '●' : ''}
                </div>
              ))}
            </div>

            {pinError && (
              <div className="text-center text-xs font-medium text-rose-400 bg-rose-950/40 p-2 rounded-lg border border-rose-800/60">
                {pinError}
              </div>
            )}

            {/* Tactile Keypad */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              {keypadOrder.map((keyVal) => {
                const isClear = keyVal === 'CLEAR';
                const isEnter = keyVal === 'ENTER';

                return (
                  <button
                    key={keyVal}
                    onClick={() => handleKeypadPress(keyVal)}
                    disabled={pinSubmitting}
                    className={`h-12 rounded-xl text-sm font-mono font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center justify-center ${
                      isEnter
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white font-sans'
                        : isClear
                        ? 'bg-amber-600 hover:bg-amber-500 text-white font-sans'
                        : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                    }`}
                  >
                    {isEnter ? 'ENTER' : isClear ? 'CLEAR' : keyVal}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <button
                onClick={() => setScrambleKeypad(!scrambleKeypad)}
                className="text-blue-400 hover:text-blue-300 flex items-center gap-1 font-mono text-[11px]"
              >
                <Hash className="w-3 h-3" />
                <span>{scrambleKeypad ? 'Standard Keypad' : 'Scramble Keypad'}</span>
              </button>

              <span className="text-[11px] text-slate-400 font-mono">
                Hint: PIN is 4829
              </span>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: MAIN MENU                                             */}
        {/* ============================================================ */}
        {atmState === 'MAIN_MENU' && (
          <div className="max-w-lg mx-auto w-full space-y-5 py-2">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="text-xs text-slate-400">Cardholder</div>
                <div className="text-base font-bold text-white">{session?.customerName}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400">Available Balance</div>
                <div className="text-base font-mono font-bold text-emerald-400 tabular-nums">
                  ₹{session?.balance?.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-mono text-slate-400 uppercase tracking-wider">
                Select Banking Service
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => setAtmState('WITHDRAW_SELECT')}
                  className="p-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold text-sm flex items-center justify-between transition-colors shadow-lg cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Banknote className="w-5 h-5" />
                    <span>Withdraw Cash</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={() => setAtmState('BALANCE_DISPLAY')}
                  className="p-4 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-semibold text-sm flex items-center justify-between border border-slate-700 transition-colors shadow cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-5 h-5 text-blue-400" />
                    <span>Check Balance</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={() => setAtmState('MINI_STATEMENT')}
                  className="p-4 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-semibold text-sm flex items-center justify-between border border-slate-700 transition-colors shadow cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-5 h-5 text-emerald-400" />
                    <span>Mini Statement</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={handleEjectCard}
                  className="p-4 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 rounded-xl font-semibold text-sm flex items-center justify-between border border-rose-800/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <X className="w-5 h-5" />
                    <span>Exit & Eject Card</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: WITHDRAW AMOUNT SELECTION                             */}
        {/* ============================================================ */}
        {atmState === 'WITHDRAW_SELECT' && (
          <div className="max-w-md mx-auto w-full space-y-5">
            <div className="text-center space-y-1">
              <h3 className="text-lg font-bold text-white">Select Withdrawal Amount</h3>
              <p className="text-xs text-slate-400 font-mono">
                Available Balance: ₹{session?.balance?.toLocaleString('en-IN')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {FAST_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  onClick={() => {
                    setSelectedAmount(amt);
                    setAtmState('WITHDRAW_CONFIRM');
                  }}
                  className="p-3.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-mono font-bold text-sm border border-slate-700 transition-colors shadow text-center cursor-pointer tabular-nums"
                >
                  ₹{amt.toLocaleString('en-IN')}
                </button>
              ))}

              <button
                onClick={() => {
                  const custom = prompt('Enter custom amount (multiples of ₹100):', '3000');
                  if (custom) {
                    const parsed = parseInt(custom, 10);
                    if (!isNaN(parsed) && parsed > 0 && parsed % 100 === 0) {
                      setSelectedAmount(parsed);
                      setAtmState('WITHDRAW_CONFIRM');
                    } else {
                      alert('Please enter a valid amount in multiples of ₹100');
                    }
                  }
                }}
                className="p-3.5 bg-blue-950/60 hover:bg-blue-900/60 text-blue-300 rounded-xl font-medium text-xs border border-blue-800/80 transition-colors shadow text-center cursor-pointer"
              >
                Other Amount...
              </button>
            </div>

            <div className="pt-2 flex justify-center">
              <button
                onClick={() => setAtmState('MAIN_MENU')}
                className="text-xs text-slate-400 hover:text-white"
              >
                ← Back to Main Menu
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: WITHDRAW CONFIRMATION                                 */}
        {/* ============================================================ */}
        {atmState === 'WITHDRAW_CONFIRM' && selectedAmount && (
          <div className="max-w-sm mx-auto text-center space-y-5 py-4">
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
              <div className="text-xs text-slate-400 font-mono">CONFIRM WITHDRAWAL</div>
              <div className="text-3xl font-mono font-bold text-white tabular-nums">
                ₹{selectedAmount.toLocaleString('en-IN')}
              </div>
              <div className="text-xs text-slate-400 border-t border-slate-800 pt-2 flex justify-between">
                <span>Account:</span>
                <span className="font-mono text-slate-200">
                  {session?.accountNumberMasked}
                </span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setAtmState('WITHDRAW_SELECT')}
                disabled={withdrawLoading}
                className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleConfirmWithdraw(selectedAmount)}
                disabled={withdrawLoading}
                className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold transition-colors shadow-lg flex items-center justify-center gap-1.5"
              >
                {withdrawLoading ? (
                  <span>Processing...</span>
                ) : (
                  <>
                    <span>Confirm</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: CASH DISPENSING MOTOR WHIRR                           */}
        {/* ============================================================ */}
        {atmState === 'DISPENSING_CASH' && (
          <div className="max-w-sm mx-auto text-center space-y-4 py-8">
            <div className="w-16 h-16 bg-blue-950/80 border-2 border-blue-500 rounded-full flex items-center justify-center mx-auto text-blue-400 animate-spin">
              <RotateCcw className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-white">Counting Cash...</h3>
              <p className="text-xs text-slate-400">
                Please wait while cash is counted and prepared for dispensing.
              </p>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: TRANSACTION SUCCESS & CASH READY                      */}
        {/* ============================================================ */}
        {atmState === 'TRANSACTION_SUCCESS' && (
          <div className="max-w-md mx-auto space-y-4 py-2">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 bg-emerald-950/80 border border-emerald-500 rounded-full flex items-center justify-center mx-auto text-emerald-400 shadow-md">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold text-white">Transaction Successful</h3>
              <p className="text-xs text-emerald-400 font-semibold">
                Please collect your cash from the dispenser below.
              </p>
            </div>

            {/* Thermal Printed Receipt Preview */}
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-2 text-xs font-mono shadow-md">
              <div className="text-center border-b border-dashed border-slate-700 pb-2">
                <div className="font-bold text-white">APEX NATIONAL BANK</div>
                <div className="text-[10px] text-slate-400">{session?.atmId}</div>
              </div>
              <div className="space-y-1 pt-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">TXN ID:</span>
                  <span className="text-white">{lastTxn?.transaction_id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">DATE/TIME:</span>
                  <span className="text-white">{lastTxn?.date} · {lastTxn?.time}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">WITHDRAWN:</span>
                  <span className="text-emerald-400 font-bold tabular-nums">
                    ₹{lastTxn?.amount?.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-1">
                  <span className="text-slate-400">NEW BALANCE:</span>
                  <span className="text-white font-bold tabular-nums">
                    ₹{lastTxn?.balance_after?.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setAtmState('MAIN_MENU')}
                className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
              >
                Another Transaction
              </button>
              <button
                onClick={handleEjectCard}
                className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold transition-colors shadow"
              >
                Done & Eject Card
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: BALANCE INQUIRY                                       */}
        {/* ============================================================ */}
        {atmState === 'BALANCE_DISPLAY' && (
          <div className="max-w-sm mx-auto text-center space-y-4 py-4">
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
              <div className="text-xs text-slate-400 font-mono">ACCOUNT BALANCE</div>
              <div className="text-3xl font-mono font-bold text-emerald-400 tabular-nums">
                ₹{session?.balance?.toLocaleString('en-IN')}
              </div>
              <div className="text-xs text-slate-400 border-t border-slate-800 pt-2 flex justify-between">
                <span>Account:</span>
                <span className="font-mono text-slate-200">{session?.accountNumberMasked}</span>
              </div>
            </div>

            <button
              onClick={() => setAtmState('MAIN_MENU')}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow"
            >
              Back to Main Menu
            </button>
          </div>
        )}

        {/* ============================================================ */}
        {/* STATE: MINI STATEMENT                                        */}
        {/* ============================================================ */}
        {atmState === 'MINI_STATEMENT' && (
          <div className="max-w-md mx-auto space-y-3 py-2">
            <div className="flex justify-between items-center pb-2 border-b border-slate-800">
              <span className="text-sm font-bold text-white">Recent Account Activity</span>
              <span className="text-xs font-mono text-emerald-400">
                Bal: ₹{session?.balance?.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="space-y-2 text-xs font-mono">
              <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-lg flex justify-between items-center">
                <div>
                  <div className="text-white font-semibold">ATM Cash Withdrawal</div>
                  <div className="text-[10px] text-slate-400">Today · {session?.atmId}</div>
                </div>
                <div className="text-rose-400 font-bold">-₹2,000</div>
              </div>

              <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-lg flex justify-between items-center">
                <div>
                  <div className="text-white font-semibold">Salary Deposit NEFT</div>
                  <div className="text-[10px] text-slate-400">Yesterday · Direct Credit</div>
                </div>
                <div className="text-emerald-400 font-bold">+₹45,000</div>
              </div>
            </div>

            <div className="pt-2 flex justify-center">
              <button
                onClick={() => setAtmState('MAIN_MENU')}
                className="px-6 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium border border-slate-700"
              >
                Back to Main Menu
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ATM Lower Hardware Facia: Physical Card Slot & Cash Dispenser Shutter */}
      <div className="bg-slate-950 px-6 py-4 border-t-2 border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Card Slot */}
        <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-2xl flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <span>Card Reader Slot</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  session ? 'bg-emerald-500 animate-pulse' : 'bg-blue-500'
                }`}
              />
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {session ? 'Card Held Securely in Reader' : 'Insert Chip Card'}
            </div>
          </div>

          {session ? (
            <button
              onClick={handleEjectCard}
              className="px-3 py-1.5 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-800/60 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              Eject Card
            </button>
          ) : (
            <button
              onClick={() => handleInsertCard()}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow"
            >
              Insert
            </button>
          )}
        </div>

        {/* Cash Dispenser Shutter */}
        <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-2xl flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <span>Cash Dispenser</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  atmState === 'TRANSACTION_SUCCESS'
                    ? 'bg-emerald-400 animate-pulse'
                    : 'bg-slate-600'
                }`}
              />
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {atmState === 'TRANSACTION_SUCCESS' ? 'Cash Available — Please Collect' : 'Shutter Closed'}
            </div>
          </div>

          <div
            className={`w-16 h-8 rounded-lg border flex items-center justify-center transition-all ${
              atmState === 'TRANSACTION_SUCCESS'
                ? 'bg-emerald-950 border-emerald-500 shadow-[0_0_12px_rgba(52,211,153,0.5)] animate-bounce'
                : 'bg-slate-950 border-slate-800'
            }`}
          >
            {atmState === 'TRANSACTION_SUCCESS' ? (
              <Banknote className="w-5 h-5 text-emerald-300" />
            ) : (
              <div className="w-10 h-1 bg-slate-800 rounded"></div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
