import { FaceStatus, FrameMetrics } from './types.js';

export interface FaceDetectionResult {
  status: FaceStatus;
  faceCount: number;
  message: string;
  isAcceptable: boolean;
}

export class FaceDetector {
  public detect(metrics: FrameMetrics): FaceDetectionResult {
    // Check scenario preset overrides if testing specific demo states
    if (metrics.scenarioPreset === 'NO_FACE') {
      return {
        status: 'NO_FACE',
        faceCount: 0,
        message: 'Face not detected. Please look at the camera.',
        isAcceptable: false,
      };
    }

    if (metrics.scenarioPreset === 'MULTIPLE_FACES') {
      return {
        status: 'MULTIPLE_FACES',
        faceCount: 2,
        message: 'Multiple faces detected. Please ensure only the cardholder is in front of the ATM.',
        isAcceptable: false,
      };
    }

    // Evaluated from live video analysis metrics
    const count = metrics.faceCount ?? 0;

    if (count === 0) {
      return {
        status: 'NO_FACE',
        faceCount: 0,
        message: 'Face not detected. Please look directly at the camera.',
        isAcceptable: false,
      };
    }

    if (count > 1) {
      return {
        status: 'MULTIPLE_FACES',
        faceCount: count,
        message: 'Multiple faces detected. Please ensure only the cardholder is in front of the ATM.',
        isAcceptable: false,
      };
    }

    // Single face detected - check geometry bounds
    const box = metrics.faceBoundingBox;
    if (box) {
      const areaRatio = (box.width * box.height) / (640 * 480);
      if (areaRatio < 0.08) {
        return {
          status: 'FACE_TOO_FAR',
          faceCount: 1,
          message: 'Please move closer to the camera.',
          isAcceptable: false,
        };
      }
      if (areaRatio > 0.75) {
        return {
          status: 'FACE_TOO_CLOSE',
          faceCount: 1,
          message: 'Please move slightly away from the camera.',
          isAcceptable: false,
        };
      }

      // Check centering bounds
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      if (centerX < 120 || centerX > 520 || centerY < 80 || centerY > 400) {
        return {
          status: 'FACE_PARTIALLY_VISIBLE',
          faceCount: 1,
          message: 'Please center your face inside the verification guide.',
          isAcceptable: false,
        };
      }
    }

    return {
      status: 'FACE_ACCEPTABLE',
      faceCount: 1,
      message: 'Face detected and aligned.',
      isAcceptable: true,
    };
  }
}
