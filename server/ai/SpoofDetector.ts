import { SpoofStatus, FrameMetrics } from './types.js';

export interface SpoofDetectionResult {
  status: SpoofStatus;
  confidence: number;
  attackVector?: string;
  message: string;
}

export class SpoofDetector {
  public detect(metrics: FrameMetrics): SpoofDetectionResult {
    // Check scenario preset
    if (metrics.scenarioPreset === 'SPOOF') {
      return {
        status: 'SPOOF',
        confidence: 0.96,
        attackVector: 'Printed Photo / Screen Presentation Attack',
        message: 'Security threat detected: presentation attack identified. ATM access has been blocked.',
      };
    }

    // High specular sheen + zero micro movement = digital screen replay or laminated photo
    const sheen = metrics.specularSheenScore ?? 0;
    const motion = metrics.microMovementEnergy ?? 0;

    if (sheen > 0.65 && motion < 0.008) {
      return {
        status: 'SPOOF',
        confidence: 0.91,
        attackVector: 'Digital Screen Replay (Glass Sheen / Static Frame)',
        message: 'Security threat detected. Mobile screen replay attack prevented.',
      };
    }

    // Completely static frame over consecutive frames = printed photo held still
    if (motion < 0.002 && (metrics.faceCount ?? 0) === 1) {
      return {
        status: 'UNCERTAIN',
        confidence: 0.72,
        attackVector: 'Static Image Suspicion',
        message: 'Suspected static presentation. Supplementary verification required.',
      };
    }

    return {
      status: 'NO_SPOOF',
      confidence: 0.94,
      message: 'No presentation attack detected.',
    };
  }
}
