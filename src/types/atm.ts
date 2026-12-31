import { 
  FaceStatus, 
  VisibilityStatus, 
  LivenessStatus, 
  SpoofStatus, 
  SecurityFinalStatus, 
  LivenessChallengeType 
} from '../../server/ai/types.js';

export type ATMState =
  | 'IDLE'
  | 'CARD_INSERTED'
  | 'AI_SECURITY_SCANNING'
  | 'SECURITY_VERIFIED'
  | 'SECURITY_DENIED'
  | 'PIN_ENTRY'
  | 'PIN_VERIFIED'
  | 'MAIN_MENU'
  | 'WITHDRAW_SELECT'
  | 'WITHDRAW_CONFIRM'
  | 'DISPENSING_CASH'
  | 'TRANSACTION_SUCCESS'
  | 'BALANCE_DISPLAY'
  | 'MINI_STATEMENT'
  | 'CARD_EJECTED';

export type DemoScenario =
  | 'REAL_WEBCAM'
  | 'GENUINE_USER'
  | 'NO_FACE'
  | 'FACE_COVERED'
  | 'SPOOF'
  | 'MULTIPLE_FACES'
  | 'CAMERA_BLOCKED';

export interface SecurityState {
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

export interface CustomerSessionData {
  sessionId: string;
  customerName: string;
  accountNumberMasked: string;
  cardReference: string;
  atmId: string;
  balance?: number;
}
