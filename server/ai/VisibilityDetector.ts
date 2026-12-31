import { VisibilityStatus, FrameMetrics } from './types.js';

export interface VisibilityCheckResult {
  status: VisibilityStatus;
  isAcceptable: boolean;
  message: string;
}

export class VisibilityDetector {
  public check(metrics: FrameMetrics): VisibilityCheckResult {
    // Check scenario preset
    if (metrics.scenarioPreset === 'CAMERA_BLOCKED') {
      return {
        status: 'CAMERA_BLOCKED',
        isAcceptable: false,
        message: 'Camera obstruction detected. Please remove any cover or obstruction.',
      };
    }

    if (metrics.scenarioPreset === 'FACE_COVERED') {
      return {
        status: 'OCCLUDED',
        isAcceptable: false,
        message: 'Face visibility insufficient. Please position your face clearly without masks or coverings.',
      };
    }

    // Camera obstruction detection: high uniformity and extreme low/high brightness
    if (metrics.uniformityIndex > 0.88 || metrics.lightingIntensity < 15) {
      return {
        status: 'CAMERA_BLOCKED',
        isAcceptable: false,
        message: 'Camera obstruction detected. Please ensure ATM camera lens is clear.',
      };
    }

    if (metrics.lightingIntensity < 35) {
      return {
        status: 'POOR_LIGHTING',
        isAcceptable: false,
        message: 'Poor ambient lighting. Please face towards the ATM illuminated panel.',
      };
    }

    if ((metrics.occlusionRatio ?? 0) > 0.35) {
      return {
        status: 'OCCLUDED',
        isAcceptable: false,
        message: 'Face visibility insufficient. Facial landmarks must remain unobstructed.',
      };
    }

    return {
      status: 'CLEAR',
      isAcceptable: true,
      message: 'Face visibility and illumination verified.',
    };
  }
}
