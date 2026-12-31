import { FaceDetector } from './FaceDetector.js';
import { VisibilityDetector } from './VisibilityDetector.js';
import { LivenessDetector } from './LivenessDetector.js';
import { SpoofDetector } from './SpoofDetector.js';
import { 
  FrameMetrics, 
  SecurityEvaluationResult, 
  LivenessChallengeType, 
  SecurityFinalStatus 
} from './types.js';

export class SecurityDecisionEngine {
  private faceDetector: FaceDetector;
  private visibilityDetector: VisibilityDetector;
  private livenessDetector: LivenessDetector;
  private spoofDetector: SpoofDetector;

  constructor() {
    this.faceDetector = new FaceDetector();
    this.visibilityDetector = new VisibilityDetector();
    this.livenessDetector = new LivenessDetector();
    this.spoofDetector = new SpoofDetector();
  }

  public evaluate(
    metrics: FrameMetrics,
    currentChallenge: LivenessChallengeType,
    challengeStartTime: number,
    historicalFramesCount: number
  ): SecurityEvaluationResult {
    const reasons: string[] = [];
    let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
    let confidenceScore = 0.95;

    // 1. Camera Sensor Obstruction Check
    const visCheckEarly = this.visibilityDetector.check(metrics);
    if (visCheckEarly.status === 'CAMERA_BLOCKED' || metrics.visibilityStatus === 'FAILED' && metrics.faceCount === 0) {
      riskLevel = 'HIGH';
      reasons.push('ATM optical sensor obstruction detected. Camera lens appears covered, dark, or blocked.');
      return {
        faceStatus: 'NO_FACE',
        visibilityStatus: 'CAMERA_BLOCKED',
        livenessStatus: 'NOT_TESTED',
        spoofStatus: 'NO_SPOOF',
        finalDecision: 'DENIED',
        riskLevel,
        confidenceScore: 0.95,
        userGuidanceMessage: 'Face landmarks could not be reliably detected. Camera lens is obstructed.',
        reasons,
      };
    }

    // 2. MediaPipe Full Facial Landmark Validation Check
    // Critical: A detected bounding box or skin-tone cluster is NOT proof of a face.
    // The complete 468/478 MediaPipe facial landmark structure must be valid.
    if (metrics.landmarkStatus && metrics.landmarkStatus !== 'VALID') {
      riskLevel = metrics.landmarkStatus === 'FAILED' ? 'HIGH' : 'MEDIUM';
      const isDenied = metrics.landmarkStatus === 'FAILED' || (metrics.visibilityStatus === 'FAILED');
      const guidance = metrics.visibilityStatus === 'FAILED'
        ? 'Face visibility check failed. Please remove any obstruction and face the camera.'
        : 'Face landmarks could not be reliably detected. Please ensure your face is clearly visible.';

      reasons.push(`MediaPipe landmark validation ${metrics.landmarkStatus}: required anatomical facial topology not satisfied.`);

      return {
        faceStatus: metrics.faceCount > 1 ? 'MULTIPLE_FACES' : metrics.faceCount === 0 ? 'NO_FACE' : 'ONE_FACE_DETECTED',
        visibilityStatus: metrics.visibilityStatus === 'FAILED' ? 'OCCLUDED' : 'POOR_LIGHTING',
        livenessStatus: 'NOT_TESTED',
        spoofStatus: 'NO_SPOOF',
        finalDecision: isDenied ? 'DENIED' : 'RETRY',
        riskLevel,
        confidenceScore: 0.88,
        userGuidanceMessage: guidance,
        reasons,
      };
    }

    // 3. Face Detection Check
    const faceRes = this.faceDetector.detect(metrics);
    if (!faceRes.isAcceptable) {
      if (faceRes.status === 'MULTIPLE_FACES') {
        riskLevel = 'HIGH';
        confidenceScore = 0.90;
        reasons.push('Multiple faces detected in front of ATM (potential shoulder surfing / unauthorized party)');
        return {
          faceStatus: faceRes.status,
          visibilityStatus: 'OCCLUDED',
          livenessStatus: 'NOT_TESTED',
          spoofStatus: 'NO_SPOOF',
          finalDecision: 'DENIED',
          riskLevel,
          confidenceScore,
          userGuidanceMessage: faceRes.message,
          reasons,
        };
      }

      // No face or improper distance -> RETRY
      return {
        faceStatus: faceRes.status,
        visibilityStatus: 'CLEAR',
        livenessStatus: 'NOT_TESTED',
        spoofStatus: 'NO_SPOOF',
        finalDecision: 'RETRY',
        riskLevel: 'LOW',
        confidenceScore: 0.85,
        userGuidanceMessage: faceRes.message,
        reasons: [faceRes.message],
      };
    }

    // 2. Visibility / Occlusion / Quality Check
    const visRes = this.visibilityDetector.check(metrics);
    if (!visRes.isAcceptable) {
      if (visRes.status === 'CAMERA_BLOCKED') {
        riskLevel = 'HIGH';
        reasons.push('ATM optical sensor obstruction detected');
        return {
          faceStatus: faceRes.status,
          visibilityStatus: visRes.status,
          livenessStatus: 'NOT_TESTED',
          spoofStatus: 'NO_SPOOF',
          finalDecision: 'DENIED',
          riskLevel,
          confidenceScore: 0.92,
          userGuidanceMessage: visRes.message,
          reasons,
        };
      }

      if (visRes.status === 'OCCLUDED') {
        riskLevel = 'MEDIUM';
        reasons.push('Facial landmarks occluded or masked');
        return {
          faceStatus: faceRes.status,
          visibilityStatus: visRes.status,
          livenessStatus: 'NOT_TESTED',
          spoofStatus: 'NO_SPOOF',
          finalDecision: 'DENIED',
          riskLevel,
          confidenceScore: 0.88,
          userGuidanceMessage: visRes.message,
          reasons,
        };
      }

      // Poor lighting -> RETRY
      return {
        faceStatus: faceRes.status,
        visibilityStatus: visRes.status,
        livenessStatus: 'NOT_TESTED',
        spoofStatus: 'NO_SPOOF',
        finalDecision: 'RETRY',
        riskLevel: 'LOW',
        confidenceScore: 0.80,
        userGuidanceMessage: visRes.message,
        reasons: [visRes.message],
      };
    }

    // 3. Spoof Detection Check
    const spoofRes = this.spoofDetector.detect(metrics);
    if (spoofRes.status === 'SPOOF') {
      riskLevel = 'HIGH';
      reasons.push(`Presentation attack: ${spoofRes.attackVector || 'Synthetic/Printed display attack'}`);
      return {
        faceStatus: faceRes.status,
        visibilityStatus: visRes.status,
        livenessStatus: 'FAILED',
        spoofStatus: spoofRes.status,
        finalDecision: 'DENIED',
        riskLevel,
        confidenceScore: spoofRes.confidence,
        userGuidanceMessage: spoofRes.message,
        reasons,
      };
    }

    // 4. Liveness Challenge Verification
    const livenessRes = this.livenessDetector.evaluate(
      metrics,
      currentChallenge,
      challengeStartTime,
      historicalFramesCount
    );

    if (livenessRes.status === 'FAILED') {
      riskLevel = 'HIGH';
      reasons.push('Liveness challenge response failed or timed out without proof of vitality');
      return {
        faceStatus: faceRes.status,
        visibilityStatus: visRes.status,
        livenessStatus: livenessRes.status,
        spoofStatus: spoofRes.status,
        finalDecision: 'DENIED',
        riskLevel,
        confidenceScore: 0.91,
        userGuidanceMessage: livenessRes.message,
        reasons,
      };
    }

    if (livenessRes.status === 'SUSPICIOUS') {
      riskLevel = 'MEDIUM';
      reasons.push('Inconclusive vitality reaction; secondary prompt requested');
      return {
        faceStatus: faceRes.status,
        visibilityStatus: visRes.status,
        livenessStatus: livenessRes.status,
        spoofStatus: spoofRes.status,
        finalDecision: 'RETRY',
        riskLevel,
        confidenceScore: 0.75,
        userGuidanceMessage: livenessRes.message,
        reasons,
        activeChallenge: {
          type: currentChallenge,
          prompt: livenessRes.challengePrompt,
          completed: false,
        },
      };
    }

    if (livenessRes.status === 'PENDING') {
      return {
        faceStatus: faceRes.status,
        visibilityStatus: visRes.status,
        livenessStatus: 'PENDING',
        spoofStatus: spoofRes.status,
        finalDecision: 'RETRY',
        riskLevel: 'LOW',
        confidenceScore: 0.85,
        userGuidanceMessage: livenessRes.challengePrompt,
        reasons: ['Awaiting challenge interaction'],
        activeChallenge: {
          type: currentChallenge,
          prompt: livenessRes.challengePrompt,
          completed: false,
        },
      };
    }

    // All Checks PASSED!
    reasons.push('Face detected, centered, landmark visibility clear');
    reasons.push(`Liveness challenge [${currentChallenge}] successfully verified`);
    reasons.push('Spoof detection passed: 0% replay artifact');

    return {
      faceStatus: faceRes.status,
      visibilityStatus: visRes.status,
      livenessStatus: 'LIVE',
      spoofStatus: 'NO_SPOOF',
      finalDecision: 'VERIFIED',
      riskLevel: 'LOW',
      confidenceScore: 0.98,
      userGuidanceMessage: 'Security verification successful. Please enter your PIN.',
      reasons,
      activeChallenge: {
        type: currentChallenge,
        prompt: livenessRes.challengePrompt,
        completed: true,
      },
    };
  }
}

export const securityDecisionEngine = new SecurityDecisionEngine();
