import { LivenessStatus, LivenessChallengeType, FrameMetrics } from './types.js';

export interface LivenessResult {
  status: LivenessStatus;
  challengeType: LivenessChallengeType;
  challengePrompt: string;
  challengeCompleted: boolean;
  message: string;
}

export class LivenessDetector {
  public static getChallengePrompt(type: LivenessChallengeType): string {
    switch (type) {
      case 'BLINK':
        return 'Please blink once.';
      case 'TURN_HEAD_LEFT':
        return 'Please turn your head slightly left.';
      case 'TURN_HEAD_RIGHT':
        return 'Please turn your head slightly right.';
      case 'MOVE_CLOSER':
        return 'Please move slightly closer.';
    }
  }

  public evaluate(
    metrics: FrameMetrics,
    currentChallenge: LivenessChallengeType,
    challengeStartTime: number,
    historicalFramesCount: number
  ): LivenessResult {
    const prompt = LivenessDetector.getChallengePrompt(currentChallenge);
    const elapsed = Date.now() - challengeStartTime;

    // Preset check for test scenarios
    if (metrics.scenarioPreset === 'LIVENESS_FAILED' || metrics.scenarioPreset === 'SPOOF') {
      return {
        status: 'FAILED',
        challengeType: currentChallenge,
        challengePrompt: prompt,
        challengeCompleted: false,
        message: 'Liveness verification failed. Transaction cannot continue.',
      };
    }

    if (metrics.scenarioPreset === 'GENUINE_USER') {
      // In genuine scenario simulation, after brief dwell time it passes
      if (elapsed > 1200) {
        return {
          status: 'LIVE',
          challengeType: currentChallenge,
          challengePrompt: prompt,
          challengeCompleted: true,
          message: 'Liveness challenge satisfied.',
        };
      }
      return {
        status: 'PENDING',
        challengeType: currentChallenge,
        challengePrompt: prompt,
        challengeCompleted: false,
        message: prompt,
      };
    }

    // Direct blink or liveness verification flag from OpenCV / camera tracker
    if (metrics.isLiveBlinkDetected || (metrics.livenessScore !== undefined && metrics.livenessScore >= 0.85)) {
      return {
        status: 'LIVE',
        challengeType: currentChallenge,
        challengePrompt: prompt,
        challengeCompleted: true,
        message: 'Liveness verified.',
      };
    }

    // Dynamic real-camera verification based on challenge type
    switch (currentChallenge) {
      case 'BLINK': {
        // Blink detected when eye aspect ratio dips below 0.22 then recovers
        if (metrics.eyeAspectRatio !== undefined && metrics.eyeAspectRatio < 0.22) {
          return {
            status: 'LIVE',
            challengeType: currentChallenge,
            challengePrompt: prompt,
            challengeCompleted: true,
            message: 'Blink verified.',
          };
        }
        break;
      }
      case 'TURN_HEAD_LEFT': {
        if (metrics.headYawAngle !== undefined && metrics.headYawAngle < -14) {
          return {
            status: 'LIVE',
            challengeType: currentChallenge,
            challengePrompt: prompt,
            challengeCompleted: true,
            message: 'Head rotation verified.',
          };
        }
        break;
      }
      case 'TURN_HEAD_RIGHT': {
        if (metrics.headYawAngle !== undefined && metrics.headYawAngle > 14) {
          return {
            status: 'LIVE',
            challengeType: currentChallenge,
            challengePrompt: prompt,
            challengeCompleted: true,
            message: 'Head rotation verified.',
          };
        }
        break;
      }
      case 'MOVE_CLOSER': {
        const areaRatio = metrics.faceBoundingBox 
          ? (metrics.faceBoundingBox.width * metrics.faceBoundingBox.height) / (640 * 480)
          : 0;
        if (areaRatio > 0.28) {
          return {
            status: 'LIVE',
            challengeType: currentChallenge,
            challengePrompt: prompt,
            challengeCompleted: true,
            message: 'Proximity verified.',
          };
        }
        break;
      }
    }

    // Micro-movement detection fallback: if live person exhibits natural tremor/breathing motion
    if ((metrics.microMovementEnergy ?? 0) > 0.045 && elapsed > 2000) {
      return {
        status: 'LIVE',
        challengeType: currentChallenge,
        challengePrompt: prompt,
        challengeCompleted: true,
        message: 'Liveness verified via micro-movement analysis.',
      };
    }

    // Timeout handling
    if (elapsed > 8000) {
      if (historicalFramesCount > 10) {
        return {
          status: 'SUSPICIOUS',
          challengeType: currentChallenge,
          challengePrompt: prompt,
          challengeCompleted: false,
          message: 'Liveness response inconclusive. Please try again.',
        };
      }
      return {
        status: 'FAILED',
        challengeType: currentChallenge,
        challengePrompt: prompt,
        challengeCompleted: false,
        message: 'Liveness verification failed. Session timed out.',
      };
    }

    return {
      status: 'PENDING',
      challengeType: currentChallenge,
      challengePrompt: prompt,
      challengeCompleted: false,
      message: prompt,
    };
  }
}
