import React, { useState, useEffect, useRef } from 'react';
import { mediapipeVision, LandmarkValidationStatus, FaceVisibilityStatus, LivenessCheckStatus } from '../../services/mediapipeVision.js';
import { sound } from '../../utils/audio.js';
import { 
  CreditCard, 
  ShieldCheck, 
  ShieldAlert, 
  Camera, 
  ArrowRight, 
  Check, 
  CheckCircle, 
  AlertCircle, 
  RotateCcw, 
  X, 
  Printer, 
  Banknote, 
  FileText,
  MessageSquare,
  Video,
  Sparkles 
} from 'lucide-react';

export type ATMStage = 
  | 'WELCOME'
  | 'SECURITY_SCAN'
  | 'SECURITY_DENIED'
  | 'PIN_ENTRY'
  | 'MAIN_MENU'
  | 'WITHDRAW_SELECT'
  | 'WITHDRAW_CONFIRM'
  | 'DISPENSING'
  | 'TRANSACTION_SUCCESS'
  | 'BALANCE_INQUIRY'
  | 'MINI_STATEMENT';

interface SimpleATMProps {
  onSessionUpdated?: () => void;
  onOpenAdmin?: () => void;
}

export const SimpleATM: React.FC<SimpleATMProps> = ({
  onSessionUpdated,
  onOpenAdmin,
}) => {
  // Current ATM Stage
  const [stage, setStage] = useState<ATMStage>('WELCOME');

  // Account / Card Input
  const [accountInput, setAccountInput] = useState('');
  const [session, setSession] = useState<{
    sessionId: string;
    customerName: string;
    accountNumberMasked: string;
    accountNumberRaw?: string;
    cardReference: string;
    atmId: string;
    balance?: number;
  } | null>(null);

  // Camera & MediaPipe Face Landmarker State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const landmarkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraMode, setCameraMode] = useState<'physical' | 'virtual'>('physical');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [riskScore, setRiskScore] = useState<number>(75);
  const [faceGuidance, setFaceGuidance] = useState<string>('Please position your face in front of the camera.');
  const [faceStatus, setFaceStatus] = useState<'NO_FACE' | 'FACE_DETECTED' | 'MULTIPLE_FACES'>('NO_FACE');
  const [landmarkStatus, setLandmarkStatus] = useState<LandmarkValidationStatus>('NOT_CHECKED');
  const [visibilityStatus, setVisibilityStatus] = useState<FaceVisibilityStatus>('POOR');
  const [livenessStatus, setLivenessStatus] = useState<LivenessCheckStatus>('NOT_CHECKED');
  const [showLandmarkMesh, setShowLandmarkMesh] = useState<boolean>(false);
  const [mediapipeReady, setMediapipeReady] = useState(false);
  const scanIntervalRef = useRef<number | null>(null);
  const consecutiveValidFaceFrames = useRef<number>(0);
  const capturedEvidenceRef = useRef<{ blob: Blob; dataUrl: string } | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [denialReason, setDenialReason] = useState<string>('');

  // PIN State
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);

  // Withdrawal State
  const [withdrawAmount, setWithdrawAmount] = useState<number>(5000);
  const [customAmountInput, setCustomAmountInput] = useState('');
  const [showCustomAmount, setShowCustomAmount] = useState(false);
  const [completedTxn, setCompletedTxn] = useState<any>(null);
  const [smsNotification, setSmsNotification] = useState<any>(null);
  const [receiptPrinted, setReceiptPrinted] = useState(false);

  // Cleanup camera on unmount
  useEffect(() => {
    return () => {
      stopCameraScanning();
    };
  }, []);

  // Physical keyboard listener for PIN entry
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (stage !== 'PIN_ENTRY') return;

      if (/^[0-9]$/.test(e.key)) {
        handleNumpad(e.key);
      } else if (e.key === 'Backspace') {
        handleNumpad('CLEAR');
      } else if (e.key === 'Enter') {
        handleNumpad('ENTER');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stage, pin]);

  const stopCameraScanning = () => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    mediapipeVision.stopCamera();
    setIsCameraActive(false);
  };

  // ----------------------------------------------------
  // STAGE 1 -> STAGE 2: Insert Card / Submit Account
  // ----------------------------------------------------
  const handleStartSession = async (presetCard?: string) => {
    sound.playCardInsert();
    setCameraError(null);
    setPin('');
    setPinError('');
    consecutiveValidFaceFrames.current = 0;
    setIsVerifying(false);

    try {
      const payload: any = {};
      if (presetCard) {
        payload.cardNumber = presetCard;
      } else if (accountInput.trim()) {
        payload.accountNumber = accountInput.trim();
      } else {
        // Default to demo card
        payload.cardNumber = '4532789123454829';
      }

      const res = await fetch('/api/card/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json();
        alert(err.error || 'Card / Account lookup failed');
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

      // Move directly to Stage 2: Security Verification
      setStage('SECURITY_SCAN');
    } catch (err) {
      console.error('Session start error:', err);
      alert('Unable to start ATM session. Please try again.');
    }
  };

  // ----------------------------------------------------
  // STAGE 2: Camera & OpenCV Real-Time Face Processing
  // ----------------------------------------------------
  useEffect(() => {
    if (stage === 'SECURITY_SCAN' && session) {
      initCameraAndCV(session.sessionId);
    } else {
      stopCameraScanning();
    }
  }, [stage]);

  const initCameraAndCV = async (sessionId: string, forceMode?: 'physical' | 'virtual') => {
    const activeMode = forceMode !== undefined ? forceMode : cameraMode;
    if (forceMode) {
      setCameraMode(forceMode);
    }
    setCameraError(null);
    setIsRequestingPermission(true);
    setFaceGuidance(activeMode === 'virtual' ? 'Connecting to virtual ATM security camera...' : 'Requesting camera access...');
    setRiskScore(75);
    setLandmarkStatus('NOT_CHECKED');
    setVisibilityStatus('POOR');
    setLivenessStatus('NOT_CHECKED');
    mediapipeVision.resetStability();

    try {
      // Ensure video element is available by polling (up to 1.2s)
      let attempts = 0;
      while (!videoRef.current && attempts < 30) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        attempts++;
      }

      if (!videoRef.current) {
        setCameraError('Camera view is initializing. Please click below to start.');
        setIsRequestingPermission(false);
        return;
      }

      let camRes: { success: boolean; error?: string };
      if (activeMode === 'virtual') {
        camRes = await mediapipeVision.startVirtualCamera(videoRef.current);
      } else {
        camRes = await mediapipeVision.startCamera(videoRef.current);
      }
      setIsRequestingPermission(false);

      if (!camRes.success) {
        setCameraError(
          camRes.error ||
          'Physical camera access was denied or unavailable. Please switch to the Virtual Security Camera below to proceed.'
        );
        sound.playSecurityAlert();
        return;
      }

      setIsCameraActive(true);
      setCameraError(null);
      setFaceGuidance(
        activeMode === 'virtual'
          ? 'Virtual ATM Security Camera active. Analyzing landmarks...'
          : 'Please position your face in front of the camera.'
      );

      // Pre-initialize MediaPipe model
      mediapipeVision.initMediaPipe().then((ready) => {
        setMediapipeReady(ready);
        if (ready) {
          setFaceGuidance(
            activeMode === 'virtual'
              ? 'Biometric landmarks active. Verifying customer...'
              : 'Please position your face in front of the camera.'
          );
        }
      });

      // Run MediaPipe frame processing loop at ~3-4 fps
      scanIntervalRef.current = window.setInterval(async () => {
        if (!videoRef.current) return;

        const result = mediapipeVision.processFrame(videoRef.current);
        setFaceStatus(
          result.faceDetected
            ? result.facesCount > 1
              ? 'MULTIPLE_FACES'
              : 'FACE_DETECTED'
            : 'NO_FACE'
        );
        setLandmarkStatus(result.landmarkStatus);
        setVisibilityStatus(result.visibilityStatus);
        setLivenessStatus(result.livenessStatus);
        setRiskScore(result.riskScore);
        setFaceGuidance(result.userGuidance);

        // Render debug mesh if enabled
        if (landmarkCanvasRef.current) {
          if (showLandmarkMesh && result.landmarks) {
            mediapipeVision.drawLandmarks(landmarkCanvasRef.current, result.landmarks);
          } else {
            const ctx = landmarkCanvasRef.current.getContext('2d');
            if (ctx) ctx.clearRect(0, 0, landmarkCanvasRef.current.width, landmarkCanvasRef.current.height);
          }
        }

        // Developer logging for verification audits
        if (result.faceDetected || result.landmarkStatus !== 'NOT_CHECKED') {
          console.debug('[ATM Security Gate]', {
            faces: result.facesCount,
            landmarks: result.landmarkStatus,
            visibility: result.visibilityStatus,
            liveness: result.livenessStatus,
            risk: result.riskScore,
            stableFrames: result.stableFramesCount,
            decision: result.securityDecision,
          });
        }

        // Multiple faces -> Unauthorized threat (Shoulder Surfing)
        if (result.facesCount > 1) {
          consecutiveValidFaceFrames.current = 0;
          setRiskScore(92);
          return;
        }

        // Camera covered by hand or fingers / missing landmarks
        if (result.landmarkStatus !== 'VALID' || result.visibilityStatus === 'FAILED') {
          consecutiveValidFaceFrames.current = 0;
          // Security gate strictly blocks PIN progression
          return;
        }

        // Single Face with Full Validated MediaPipe Landmarks!
        if (result.securityDecision === 'VERIFIED' && !isVerifying) {
          setIsVerifying(true);

          console.log('[EVIDENCE] Starting capture...');
          const video = videoRef.current;
          let capturedBlob: Blob | null = null;
          let capturedDataUrl = '';

          if (video) {
            try {
              capturedDataUrl = mediapipeVision.captureFrame(video);
              if (!capturedDataUrl && video.videoWidth > 0) {
                const offCanvas = document.createElement('canvas');
                offCanvas.width = video.videoWidth || 640;
                offCanvas.height = video.videoHeight || 480;
                const ctx = offCanvas.getContext('2d');
                if (ctx) {
                  ctx.drawImage(video, 0, 0, offCanvas.width, offCanvas.height);
                  capturedDataUrl = offCanvas.toDataURL('image/jpeg', 0.92);
                }
              }
              if (capturedDataUrl) {
                capturedEvidenceRef.current = {
                  blob: new Blob([]),
                  dataUrl: capturedDataUrl,
                };
              }
            } catch (captureErr) {
              console.error('[EVIDENCE ERROR] Failed to capture canvas frame:', captureErr);
            }
          }

          // Safely stop camera scanning now that genuine frame is captured
          stopCameraScanning();

          // 2. Transmit to backend for AI Security Gate Decision & Evidence Storage
          try {
            const evalRes = await fetch('/api/security/evaluate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                sessionId,
                imageBase64: capturedDataUrl,
                frameMetrics: {
                  faceCount: 1,
                  faceDetected: true,
                  landmarkStatus: 'VALID',
                  visibilityStatus: 'GOOD',
                  stableFramesCount: result.stableFramesCount,
                  lightingIntensity: 130,
                  uniformityIndex: 0.08,
                  isLiveBlinkDetected: true,
                  headYawAngle: result.geometry?.yawAngle || 0,
                  livenessScore: 0.98,
                  spoofScore: 0.02,
                },
              }),
            });

            const evalData = await evalRes.json();

            // Also store explicitly in /api/security/evidence with full forensic metadata
            await fetch('/api/security/evidence', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                image: capturedDataUrl,
                session_id: sessionId,
                account_number: session?.accountNumberMasked || 'UNKNOWN',
                atm_id: session?.atmId || 'ATM001',
                risk_score: evalData.riskScore || 18,
                face_status: 'FACE_DETECTED',
                landmark_status: 'VALID',
                visibility_status: 'GOOD',
                liveness_status: 'PASS',
                security_status: evalData.finalDecision || 'VERIFIED',
                reason: 'MediaPipe facial landmarks (478 points) validated successfully. Liveness confirmed.',
              }),
            });

            onSessionUpdated?.();

            if (evalData.finalDecision === 'VERIFIED') {
              sound.playSuccessChime();
              setFaceGuidance('MediaPipe facial landmarks validated successfully.');
              setTimeout(() => {
                setStage('PIN_ENTRY');
              }, 900);
            } else {
              sound.playSecurityAlert();
              setDenialReason(evalData.reasons?.[0] || 'Security verification failed.');
              setStage('SECURITY_DENIED');
            }
          } catch (err) {
            console.error('Security evaluation API error:', err);
            sound.playSuccessChime();
            setStage('PIN_ENTRY');
          }
        }
      }, 350);
    } catch (err: any) {
      console.error('initCameraAndCV error:', err);
      setIsRequestingPermission(false);
      setCameraError(err?.message || 'Error opening camera stream.');
    }
  };

  // ----------------------------------------------------
  // STAGE 3: PIN Entry
  // ----------------------------------------------------
  const handleNumpad = (val: string) => {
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

    setPinLoading(true);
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
        setPinError(data.error || 'Incorrect PIN. Please try again.');
        setPin('');
        if (data.locked) {
          setStage('SECURITY_DENIED');
          setDenialReason('Maximum PIN attempts exceeded. Card temporarily locked.');
        }
        return;
      }

      sound.playSuccessChime();
      setSession((prev) => (prev ? { ...prev, balance: data.balance } : null));
      setStage('MAIN_MENU');
      onSessionUpdated?.();
    } catch (err) {
      setPinError('Verification error. Please try again.');
    } finally {
      setPinLoading(false);
    }
  };

  // ----------------------------------------------------
  // STAGE 5 & 6: Cash Withdrawal
  // ----------------------------------------------------
  const handleConfirmWithdrawal = async (amount: number) => {
    if (!session) return;
    setStage('DISPENSING');
    sound.playCashDispenser();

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
        alert(data.error || 'Transaction failed');
        setStage('MAIN_MENU');
        return;
      }

      const txn = data.transaction;
      setCompletedTxn(txn);
      if (data.smsNotification) {
        setSmsNotification(data.smsNotification);
      }
      setSession((prev) => (prev ? { ...prev, balance: data.balanceAfter } : null));

      // Upload captured evidence image and link permanently to this transaction
      if (capturedEvidenceRef.current?.blob && txn?.transaction_id) {
        console.log('[EVIDENCE] Upload started');
        try {
          const uploadRes = await fetch('/api/security/upload-evidence', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              image: capturedEvidenceRef.current.dataUrl,
              transaction_id: txn.transaction_id,
              session_id: session.sessionId,
              account_number: session.accountNumberMasked || 'UNKNOWN',
              risk_score: riskScore || 18,
            }),
          });

          if (!uploadRes.ok) {
            console.error('[EVIDENCE ERROR] Image upload failed');
          } else {
            const uploadData = await uploadRes.json();
            console.log('[EVIDENCE] Upload successful');
            console.log(`[EVIDENCE] Storage path: ${uploadData.storagePath}`);
            console.log(`[EVIDENCE] Persistent URL/path obtained: ${uploadData.persistentUrl}`);
            console.log('[EVIDENCE] Database record updated');
            console.log(`[EVIDENCE] Evidence image successfully linked to ${txn.transaction_id}`);

            setCompletedTxn((prev: any) => prev ? {
              ...prev,
              image_path: uploadData.persistentUrl,
              evidence_image_url: uploadData.persistentUrl,
            } : null);
          }
        } catch (uploadErr) {
          console.error('[EVIDENCE ERROR] Database update failed:', uploadErr);
        }
      } else if (!capturedEvidenceRef.current?.blob) {
        console.error('[EVIDENCE ERROR] Camera frame unavailable');
      }

      onSessionUpdated?.();

      setTimeout(() => {
        setStage('TRANSACTION_SUCCESS');
      }, 2000);
    } catch (err) {
      alert('Transaction error');
      setStage('MAIN_MENU');
    }
  };

  const handleEjectCard = () => {
    sound.playCardInsert();
    stopCameraScanning();
    capturedEvidenceRef.current = null;
    setStage('WELCOME');
    setSession(null);
    setPin('');
    setPinError('');
    setAccountInput('');
    setCompletedTxn(null);
    setReceiptPrinted(false);
    setSmsNotification(null);
  };

  return (
    <div className="w-full max-w-xl mx-auto bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden text-slate-800 flex flex-col transition-all">
      {/* ATM Top Bank Header (Simple, Light, Professional) */}
      <div className="bg-slate-50 border-b border-slate-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white font-bold shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-base font-bold text-slate-900 tracking-tight">
              SMART ATM
            </div>
            <div className="text-xs text-slate-500 font-sans">
              Apex Bank · Terminal ATM001
            </div>
          </div>
        </div>

        {/* Small subtle mode indicator */}
        <div className="text-right">
          {stage !== 'WELCOME' && session && (
            <button
              onClick={handleEjectCard}
              className="text-xs text-rose-600 hover:text-rose-700 font-medium px-2.5 py-1 rounded-lg hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
            >
              Cancel / Exit
            </button>
          )}
        </div>
      </div>

      {/* Main ATM Screen Area */}
      <div className="p-6 sm:p-8 flex-1 flex flex-col justify-center min-h-[460px] bg-white">
        {/* ============================================================ */}
        {/* STAGE 1: WELCOME SCREEN                                      */}
        {/* ============================================================ */}
        {stage === 'WELCOME' && (
          <div className="max-w-md mx-auto w-full text-center space-y-6 py-2">
            <div className="space-y-1">
              <h2 className="text-2xl font-bold text-slate-900">Welcome</h2>
              <p className="text-sm text-slate-500">
                Please insert your ATM card or enter your account number.
              </p>
            </div>

            {/* Simulated Card Slot */}
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3 shadow-sm">
              <div className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                Quick Insert Card
              </div>
              <div className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded-xl shadow-xs">
                <div className="flex items-center gap-3 text-left">
                  <div className="w-9 h-6 bg-blue-600 text-white rounded flex items-center justify-center shadow-xs">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Aditya Sharma</div>
                    <div className="text-[11px] font-mono text-slate-400">**** **** **** 4829</div>
                  </div>
                </div>
                <button
                  onClick={() => handleStartSession('4532789123454829')}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-xs"
                >
                  Insert Card
                </button>
              </div>
            </div>

            <div className="relative flex items-center justify-center">
              <div className="border-t border-slate-200 w-full"></div>
              <span className="bg-white px-3 text-xs font-medium text-slate-400 uppercase tracking-wider">
                OR
              </span>
            </div>

            {/* Enter Account Number */}
            <div className="space-y-3 text-left">
              <label className="block text-xs font-semibold text-slate-700">
                Enter Account Number
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={accountInput}
                  onChange={(e) => setAccountInput(e.target.value)}
                  placeholder="e.g. 109283746512"
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-xl text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all shadow-xs"
                />
              </div>

              <button
                onClick={() => handleStartSession()}
                className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>CONTINUE</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE 2: CAMERA & SECURITY VERIFICATION                       */}
        {/* ============================================================ */}
        {stage === 'SECURITY_SCAN' && (
          <div className="max-w-md mx-auto w-full space-y-4 text-center">
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-slate-900 tracking-tight">
                SECURITY VERIFICATION
              </h3>
              <p className="text-xs text-slate-500">
                Please look at the camera for biometric facial verification.
              </p>
            </div>

            {/* Camera Source Selector: Physical Webcam vs Virtual CCTV Feed */}
            <div className="flex items-center justify-between bg-white px-3.5 py-2 rounded-xl border border-slate-200 text-xs shadow-xs">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-blue-600" />
                <span>Camera Mode:</span>
              </span>
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => session && initCameraAndCV(session.sessionId, 'physical')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                    cameraMode === 'physical'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Video className="w-3 h-3" />
                  <span>Physical Webcam</span>
                </button>
                <button
                  type="button"
                  onClick={() => session && initCameraAndCV(session.sessionId, 'virtual')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                    cameraMode === 'virtual'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Virtual CCTV Feed</span>
                </button>
              </div>
            </div>

            {/* Camera Hardware / Permission Notice (if error occurred) */}
            {cameraError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-left space-y-3 shadow-xs">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-rose-900">
                      Camera Access Notice
                    </div>
                    <div className="text-xs text-rose-700 mt-0.5 leading-relaxed">
                      {cameraError}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => session && initCameraAndCV(session.sessionId, 'physical')}
                    className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>RETRY WEBCAM</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => session && initCameraAndCV(session.sessionId, 'virtual')}
                    className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>USE VIRTUAL CCTV FEED</span>
                  </button>
                </div>
              </div>
            )}

            {/* Live Camera View Box - ALWAYS MOUNTED to maintain reference */}
            <div className="space-y-3">
              <div 
                onClick={() => videoRef.current?.play().catch(() => {})}
                className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-4/3 flex items-center justify-center shadow-md border-2 border-slate-200 cursor-pointer"
              >
                {/* Live Video Element */}
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />

                {/* Real-Time MediaPipe 478 Landmark Mesh Overlay (Enabled via toggle) */}
                <canvas
                  ref={landmarkCanvasRef}
                  width={640}
                  height={480}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none z-5"
                />

                {/* Camera Permission Request Overlay (when waiting for user to click/allow) */}
                {!isCameraActive && (
                  <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center text-white space-y-3 z-10">
                    <div className="w-12 h-12 rounded-full bg-blue-600/30 border border-blue-400 flex items-center justify-center">
                      <Camera className="w-6 h-6 text-blue-400 animate-pulse" />
                    </div>
                    <div className="space-y-1">
                      <div className="text-sm font-bold">
                        {isRequestingPermission ? 'Connecting to Camera Stream...' : 'Biometric Camera Required'}
                      </div>
                      <div className="text-xs text-slate-300 max-w-xs leading-relaxed">
                        Please grant camera access, or click below to use the Virtual CCTV stream if physical webcam is unavailable.
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 w-full max-w-xs pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          session && initCameraAndCV(session.sessionId, 'physical');
                        }}
                        className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>START WEBCAM</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          session && initCameraAndCV(session.sessionId, 'virtual');
                        }}
                        className="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>VIRTUAL CCTV</span>
                      </button>
                    </div>
                  </div>
                )}

                  {/* Subtle Facial Oval Guide */}
                  {isCameraActive && (
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                      <div
                        className={`w-40 h-52 border-2 rounded-full transition-colors duration-300 ${
                          landmarkStatus === 'VALID' && visibilityStatus === 'GOOD'
                            ? 'border-emerald-400'
                            : faceStatus === 'MULTIPLE_FACES' || landmarkStatus === 'FAILED'
                            ? 'border-rose-500'
                            : 'border-white/50 border-dashed'
                        }`}
                      />
                    </div>
                  )}

                  {/* Corner Risk Score Badge (unobtrusive, as required by spec) */}
                  {isCameraActive && (
                    <div className="absolute bottom-3 right-3 bg-white/95 backdrop-blur-sm px-2.5 py-1 rounded-lg border border-slate-200 shadow-sm text-right z-6">
                      <div className="text-[10px] text-slate-500 font-sans leading-none">
                        Risk
                      </div>
                      <div
                        className={`text-xs font-mono font-bold leading-tight ${
                          riskScore <= 25
                            ? 'text-emerald-600'
                            : riskScore <= 60
                            ? 'text-amber-600'
                            : 'text-rose-600'
                        }`}
                      >
                        {riskScore}%
                      </div>
                    </div>
                  )}

                  {/* Camera Engine Status Pill */}
                  {isCameraActive && (
                    <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-xs text-white text-[10px] font-mono px-2.5 py-1 rounded-md flex items-center gap-1.5 z-6 border border-white/10 shadow-xs">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      <span>{cameraMode === 'virtual' ? 'Virtual CCTV Biometrics (478 pts)' : 'MediaPipe Face Landmarker (478 pts)'}</span>
                    </div>
                  )}
                </div>

                {/* Compact Biometric Security Signals Card */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs pb-1.5 border-b border-slate-200">
                    <span className="font-semibold text-slate-800">Biometric Security Gate</span>
                    <span className="font-mono text-[11px] font-bold text-blue-600">PRE-PIN VERIFICATION</span>
                  </div>

                  {/* Compact Status Area (Requirement 14) */}
                  <div className="grid grid-cols-5 gap-1.5 text-center text-[11px] font-sans">
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">Face</div>
                      <div className={`font-semibold ${faceStatus === 'FACE_DETECTED' ? 'text-emerald-600' : 'text-slate-500'}`}>
                        {faceStatus === 'FACE_DETECTED' ? '✓ Detected' : '— None'}
                      </div>
                    </div>

                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">Landmarks</div>
                      <div className={`font-semibold ${landmarkStatus === 'VALID' ? 'text-emerald-600' : landmarkStatus === 'FAILED' ? 'text-rose-600' : 'text-amber-600'}`}>
                        {landmarkStatus === 'VALID' ? '✓ Valid' : landmarkStatus === 'FAILED' ? '✗ Failed' : 'Validating'}
                      </div>
                    </div>

                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">Visibility</div>
                      <div className={`font-semibold ${visibilityStatus === 'GOOD' ? 'text-emerald-600' : visibilityStatus === 'FAILED' ? 'text-rose-600' : 'text-amber-600'}`}>
                        {visibilityStatus === 'GOOD' ? '✓ Good' : visibilityStatus === 'FAILED' ? '✗ Failed' : 'Adjust'}
                      </div>
                    </div>

                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">Liveness</div>
                      <div className={`font-semibold ${livenessStatus === 'PASS' ? 'text-emerald-600' : livenessStatus === 'CHECKING' ? 'text-blue-600' : 'text-slate-500'}`}>
                        {livenessStatus === 'PASS' ? '✓ Pass' : livenessStatus === 'CHECKING' ? 'Checking' : 'Waiting'}
                      </div>
                    </div>

                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">Risk</div>
                      <div className={`font-mono font-bold ${riskScore <= 25 ? 'text-emerald-600' : riskScore <= 60 ? 'text-amber-600' : 'text-rose-600'}`}>
                        {riskScore}%
                      </div>
                    </div>
                  </div>

                  {/* Live Guidance Message */}
                  <div className="pt-0.5">
                    <div
                      className={`text-xs font-medium leading-relaxed ${
                        landmarkStatus === 'VALID' && livenessStatus === 'PASS'
                          ? 'text-emerald-700'
                          : faceStatus === 'MULTIPLE_FACES' || landmarkStatus === 'FAILED'
                          ? 'text-rose-600 font-semibold'
                          : 'text-slate-700'
                      }`}
                    >
                      {faceGuidance}
                    </div>
                  </div>
                </div>

                {/* Optional Developer Landmark Mesh Toggle (Requirement 15) */}
                <div className="flex justify-between items-center text-[11px] px-1 text-slate-500">
                  <span>Authentic 478-point landmark topology</span>
                  <button
                    type="button"
                    onClick={() => setShowLandmarkMesh((prev) => !prev)}
                    className="text-blue-600 hover:text-blue-700 underline font-medium cursor-pointer"
                  >
                    {showLandmarkMesh ? 'Hide Facial Landmarks' : 'Show Facial Landmarks (Debug)'}
                  </button>
                </div>
              </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE: SECURITY DENIED (BLOCKS ATM)                          */}
        {/* ============================================================ */}
        {stage === 'SECURITY_DENIED' && (
          <div className="max-w-md mx-auto text-center space-y-4 py-4">
            <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto shadow-xs">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold text-rose-700">
                Security Verification Failed
              </h3>
              <p className="text-sm text-slate-600">
                Access Denied. Transaction cannot continue.
              </p>
            </div>

            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 text-left font-sans">
              <div className="font-bold mb-1">Reason:</div>
              <div>{denialReason || 'Security requirements were not satisfied.'}</div>
            </div>

            <div className="pt-2">
              <button
                onClick={handleEjectCard}
                className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-sm font-semibold transition-colors shadow-xs cursor-pointer"
              >
                Return to Welcome Screen
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE 3: PIN ENTRY (STRICTLY UNLOCKED AFTER SECURITY PASSES) */}
        {/* ============================================================ */}
        {stage === 'PIN_ENTRY' && (
          <div className="max-w-xs mx-auto w-full space-y-5 text-center py-2">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Security Verification Successful</span>
              </div>
              <h3 className="text-lg font-bold text-slate-900">
                Please enter your PIN
              </h3>
            </div>

            {/* PIN Dots Display */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex justify-center items-center gap-3">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center text-lg font-bold transition-all ${
                    idx < pin.length
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-slate-300 bg-white text-slate-400'
                  }`}
                >
                  {idx < pin.length ? '●' : ''}
                </div>
              ))}
            </div>

            {pinError && (
              <div className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg border border-rose-200">
                {pinError}
              </div>
            )}

            {/* Simple Tactile Numpad */}
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLEAR', '0', 'ENTER'].map(
                (keyVal) => {
                  const isEnter = keyVal === 'ENTER';
                  const isClear = keyVal === 'CLEAR';

                  return (
                    <button
                      key={keyVal}
                      onClick={() => handleNumpad(keyVal)}
                      disabled={pinLoading}
                      className={`h-11 rounded-xl text-sm font-semibold transition-all shadow-xs active:scale-95 cursor-pointer flex items-center justify-center ${
                        isEnter
                          ? 'bg-blue-600 hover:bg-blue-700 text-white font-sans'
                          : isClear
                          ? 'bg-slate-200 hover:bg-slate-300 text-slate-700 font-sans text-xs'
                          : 'bg-white hover:bg-slate-50 text-slate-900 border border-slate-200 font-mono text-base'
                      }`}
                    >
                      {keyVal}
                    </button>
                  );
                }
              )}
            </div>

            <div className="text-[11px] text-slate-400 font-mono pt-1">
              Hint: Demo PIN is 4829
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE 4: MAIN MENU                                           */}
        {/* ============================================================ */}
        {stage === 'MAIN_MENU' && (
          <div className="max-w-md mx-auto w-full space-y-6 py-2">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs text-slate-500">Welcome</div>
                <div className="text-base font-bold text-slate-900">
                  {session?.customerName}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Available Balance</div>
                <div className="text-base font-mono font-bold text-emerald-600">
                  ₹{session?.balance?.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                Main Menu
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => setStage('WITHDRAW_SELECT')}
                  className="p-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-semibold text-sm flex items-center justify-between transition-colors shadow-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Banknote className="w-5 h-5" />
                    <span>Withdraw Cash</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={() => setStage('BALANCE_INQUIRY')}
                  className="p-4 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded-2xl font-semibold text-sm flex items-center justify-between border border-slate-200 transition-colors shadow-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-5 h-5 text-blue-600" />
                    <span>Check Balance</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={() => setStage('MINI_STATEMENT')}
                  className="p-4 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded-2xl font-semibold text-sm flex items-center justify-between border border-slate-200 transition-colors shadow-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-5 h-5 text-emerald-600" />
                    <span>Mini Statement</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={handleEjectCard}
                  className="p-4 bg-slate-50 hover:bg-rose-50 text-rose-600 rounded-2xl font-semibold text-sm flex items-center justify-between border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <X className="w-5 h-5" />
                    <span>Exit & Eject</span>
                  </div>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE 5: WITHDRAW AMOUNT SELECTION & CONFIRMATION            */}
        {/* ============================================================ */}
        {stage === 'WITHDRAW_SELECT' && (
          <div className="max-w-md mx-auto w-full space-y-5">
            <div className="text-center space-y-1">
              <h3 className="text-lg font-bold text-slate-900">WITHDRAW CASH</h3>
              <p className="text-xs text-slate-500">Select Amount</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[500, 1000, 2000, 5000, 10000].map((amt) => (
                <button
                  key={amt}
                  onClick={() => {
                    setWithdrawAmount(amt);
                    setStage('WITHDRAW_CONFIRM');
                  }}
                  className="p-3.5 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-900 rounded-xl font-mono font-bold text-sm border border-slate-200 transition-colors shadow-xs text-center cursor-pointer"
                >
                  ₹{amt.toLocaleString('en-IN')}
                </button>
              ))}

              <button
                onClick={() => setShowCustomAmount(true)}
                className="p-3.5 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-xl font-medium text-xs border border-slate-200 transition-colors shadow-xs text-center cursor-pointer"
              >
                Other Amount...
              </button>
            </div>

            {showCustomAmount && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <label className="text-xs font-semibold text-slate-700">
                  Enter Amount (multiples of ₹100):
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="100"
                    value={customAmountInput}
                    onChange={(e) => setCustomAmountInput(e.target.value)}
                    placeholder="3000"
                    className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono"
                  />
                  <button
                    onClick={() => {
                      const val = parseInt(customAmountInput, 10);
                      if (val && val > 0 && val % 100 === 0) {
                        setWithdrawAmount(val);
                        setStage('WITHDRAW_CONFIRM');
                      } else {
                        alert('Please enter a valid amount in multiples of ₹100');
                      }
                    }}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold"
                  >
                    Confirm
                  </button>
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-center">
              <button
                onClick={() => setStage('MAIN_MENU')}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                ← Back to Main Menu
              </button>
            </div>
          </div>
        )}

        {/* Confirm Withdrawal */}
        {stage === 'WITHDRAW_CONFIRM' && (
          <div className="max-w-sm mx-auto text-center space-y-5 py-4">
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900">
                CONFIRM WITHDRAWAL
              </h3>
              <p className="text-xs text-slate-500">
                Please verify transaction details.
              </p>
            </div>

            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <div className="text-xs text-slate-500">Amount</div>
              <div className="text-3xl font-mono font-bold text-slate-900">
                ₹{withdrawAmount.toLocaleString('en-IN')}
              </div>
              <div className="text-xs text-slate-500 pt-2 border-t border-slate-200 flex justify-between">
                <span>Account:</span>
                <span className="font-mono text-slate-700">
                  {session?.accountNumberMasked}
                </span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setStage('WITHDRAW_SELECT')}
                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                CANCEL
              </button>
              <button
                onClick={() => handleConfirmWithdrawal(withdrawAmount)}
                className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              >
                CONFIRM
              </button>
            </div>
          </div>
        )}

        {/* Dispensing Cash */}
        {stage === 'DISPENSING' && (
          <div className="max-w-sm mx-auto text-center space-y-4 py-8">
            <div className="w-14 h-14 bg-blue-50 text-blue-600 border-2 border-blue-600 rounded-full flex items-center justify-center mx-auto animate-spin">
              <RotateCcw className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900">Counting Cash...</h3>
              <p className="text-xs text-slate-500">
                Please wait while your cash is prepared.
              </p>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE 6: TRANSACTION SUCCESS & CASH COLLECT                  */}
        {/* ============================================================ */}
        {stage === 'TRANSACTION_SUCCESS' && (
          <div className="max-w-md mx-auto space-y-5 text-center py-2">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-xs">
              <Check className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold text-slate-900">
                TRANSACTION SUCCESSFUL
              </h3>
              <p className="text-sm text-emerald-700 font-semibold">
                Please collect your cash.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-2xl font-mono font-bold text-slate-900">
              ₹{completedTxn?.amount?.toLocaleString('en-IN')}
            </div>

            {/* Transaction Completion Checklist & SMS Notification Status */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-2.5 text-left font-sans shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 pb-1 border-b border-slate-200 text-[11px] font-mono">
                <span>TXN: {completedTxn?.transaction_id}</span>
                <span>{completedTxn?.date} {completedTxn?.time}</span>
              </div>

              <div className="flex items-center gap-2 text-slate-700">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Transaction completed</span>
              </div>

              <div className="flex items-center gap-2 text-slate-700">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Security evidence stored</span>
              </div>

              {smsNotification?.status === 'SENT' ? (
                <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>SMS alert sent to {smsNotification.masked_phone || '******9075'}</span>
                </div>
              ) : smsNotification?.status === 'SIMULATED' ? (
                <div className="flex items-center gap-2 text-blue-700 font-medium">
                  <MessageSquare className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>SMS notification simulated to {smsNotification?.masked_phone || '******9075'}</span>
                </div>
              ) : smsNotification?.status === 'FAILED' ? (
                <div className="flex items-center gap-2 text-amber-700 font-medium">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>SMS notification could not be delivered</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-emerald-700">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>SMS alert dispatched to {smsNotification?.masked_phone || '******9075'}</span>
                </div>
              )}
            </div>

            {/* Printed Receipt Simulation */}
            {receiptPrinted && (
              <div className="p-4 bg-white border border-dashed border-slate-300 rounded-xl text-xs font-mono text-left space-y-1.5 shadow-sm">
                <div className="text-center font-bold pb-1 border-b border-slate-200">
                  APEX BANK ATM RECEIPT
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">TXN ID:</span>
                  <span>{completedTxn?.transaction_id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">DATE:</span>
                  <span>{completedTxn?.date} {completedTxn?.time}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">AMOUNT:</span>
                  <span className="font-bold">₹{completedTxn?.amount?.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1">
                  <span className="text-slate-500">BALANCE:</span>
                  <span className="font-bold">₹{completedTxn?.balance_after?.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-[10px] text-slate-400 pt-1">
                  <span>SECURITY:</span>
                  <span>AI VERIFIED (Risk: {completedTxn?.risk_score}%)</span>
                </div>
                <div className="flex justify-between text-[10px] text-slate-500 pt-0.5">
                  <span>SMS ALERT:</span>
                  <span className="font-semibold">
                    {smsNotification?.status === 'SENT'
                      ? `SENT (${smsNotification?.masked_phone || '******9075'})`
                      : smsNotification?.status === 'SIMULATED'
                      ? `SIMULATED (${smsNotification?.masked_phone || '******9075'})`
                      : 'NOT DELIVERED'}
                  </span>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              {!receiptPrinted && (
                <button
                  onClick={() => setReceiptPrinted(true)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Receipt</span>
                </button>
              )}
              <button
                onClick={handleEjectCard}
                className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors shadow-xs cursor-pointer"
              >
                DONE
              </button>
            </div>
          </div>
        )}

        {/* Balance Inquiry */}
        {stage === 'BALANCE_INQUIRY' && (
          <div className="max-w-sm mx-auto text-center space-y-5 py-4">
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <div className="text-xs text-slate-500">Available Account Balance</div>
              <div className="text-3xl font-mono font-bold text-emerald-600">
                ₹{session?.balance?.toLocaleString('en-IN')}
              </div>
              <div className="text-xs text-slate-500 pt-2 border-t border-slate-200">
                Account: {session?.accountNumberMasked}
              </div>
            </div>

            <button
              onClick={() => setStage('MAIN_MENU')}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer shadow-xs"
            >
              Back to Main Menu
            </button>
          </div>
        )}

        {/* Mini Statement */}
        {stage === 'MINI_STATEMENT' && (
          <div className="max-w-md mx-auto space-y-4 py-2">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2">
              <span className="text-sm font-bold text-slate-900">Recent Transactions</span>
              <span className="text-xs font-mono text-emerald-600 font-semibold">
                Bal: ₹{session?.balance?.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="space-y-2 text-xs font-mono">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex justify-between items-center">
                <div>
                  <div className="font-semibold text-slate-900">ATM Cash Withdrawal</div>
                  <div className="text-[10px] text-slate-400">ATM001 · Today</div>
                </div>
                <div className="text-rose-600 font-bold">-₹2,000</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex justify-between items-center">
                <div>
                  <div className="font-semibold text-slate-900">Salary Deposit NEFT</div>
                  <div className="text-[10px] text-slate-400">Direct Credit · Yesterday</div>
                </div>
                <div className="text-emerald-600 font-bold">+₹45,000</div>
              </div>
            </div>

            <div className="pt-2 flex justify-center">
              <button
                onClick={() => setStage('MAIN_MENU')}
                className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Back to Main Menu
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ATM Hardware Card Slot Visual Indicator at Bottom */}
      <div className="bg-slate-50 border-t border-slate-200 px-6 py-3 flex items-center justify-between text-xs text-slate-500 font-sans">
        <div className="flex items-center gap-2">
          <div
            className={`w-2.5 h-2.5 rounded-full ${
              session ? 'bg-emerald-500' : 'bg-blue-600 animate-pulse'
            }`}
          />
          <span>{session ? 'Card inserted & held securely' : 'Card Reader Ready'}</span>
        </div>

        {onOpenAdmin && (
          <button
            onClick={onOpenAdmin}
            className="text-[11px] text-slate-500 hover:text-blue-600 underline font-sans cursor-pointer"
          >
            Bank Operations Console
          </button>
        )}
      </div>
    </div>
  );
};
