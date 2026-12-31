export type FaceStatus = 
  | 'NO_FACE'
  | 'ONE_FACE_DETECTED'
  | 'MULTIPLE_FACES'
  | 'FACE_TOO_FAR'
  | 'FACE_TOO_CLOSE'
  | 'FACE_PARTIALLY_VISIBLE'
  | 'FACE_ACCEPTABLE';

export type VisibilityStatus =
  | 'CLEAR'
  | 'OCCLUDED'
  | 'CAMERA_BLOCKED'
  | 'POOR_LIGHTING'
  | 'OFF_CENTER';

export type LivenessChallengeType = 
  | 'BLINK'
  | 'TURN_HEAD_LEFT'
  | 'TURN_HEAD_RIGHT'
  | 'MOVE_CLOSER';

export type LivenessStatus = 
  | 'LIVE'
  | 'SUSPICIOUS'
  | 'FAILED'
  | 'PENDING'
  | 'NOT_TESTED';

export type SpoofStatus = 
  | 'NO_SPOOF'
  | 'SPOOF'
  | 'UNCERTAIN';

export type SecurityFinalStatus = 
  | 'VERIFIED'
  | 'RETRY'
  | 'DENIED';

export interface FrameMetrics {
  faceCount: number;
  faceBoundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  lightingIntensity: number; // 0 to 255
  uniformityIndex: number;   // 0 to 1 (high = camera blocked/blank)
  headYawAngle?: number;      // degrees left/right (-45 to +45)
  eyeAspectRatio?: number;    // EAR (blink check: < 0.2 means eyes shut)
  microMovementEnergy?: number; // micro-motion variance across frames
  specularSheenScore?: number;  // glare/screen reflection index
  occlusionRatio?: number;    // 0 to 1
  scenarioPreset?: string;    // If user clicked one of the 6 scenario test modes
  landmarkStatus?: 'VALID' | 'INSUFFICIENT' | 'FAILED' | 'NOT_CHECKED';
  visibilityStatus?: 'GOOD' | 'ACCEPTABLE' | 'FAILED' | 'POOR';
  stableFramesCount?: number;
  isLiveBlinkDetected?: boolean;
  livenessScore?: number;
  faceDetected?: boolean;
  spoofScore?: number;
  capturedEvidenceFrame?: string; // base64 preview frame
}

export interface SecurityEvaluationResult {
  faceStatus: FaceStatus;
  visibilityStatus: VisibilityStatus;
  livenessStatus: LivenessStatus;
  spoofStatus: SpoofStatus;
  finalDecision: SecurityFinalStatus;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  confidenceScore: number;
  userGuidanceMessage: string;
  reasons: string[];
  activeChallenge?: {
    type: LivenessChallengeType;
    prompt: string;
    completed: boolean;
  };
}
