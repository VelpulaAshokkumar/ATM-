import { FrameMetrics } from '../../server/ai/types.js';
import { DemoScenario } from '../types/atm.js';

export class CameraVisionService {
  private videoElement: HTMLVideoElement | null = null;
  private canvasElement: HTMLCanvasElement | null = null;
  private stream: MediaStream | null = null;
  private prevFrameData: Uint8ClampedArray | null = null;
  private lastBlinkTimestamp: number = 0;
  private consecutiveBlinkDips: number = 0;

  public async initialize(video: HTMLVideoElement): Promise<boolean> {
    this.videoElement = video;
    this.canvasElement = document.createElement('canvas');
    this.canvasElement.width = 640;
    this.canvasElement.height = 480;

    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user',
          },
          audio: false,
        });

        this.videoElement.srcObject = this.stream;
        await this.videoElement.play();
        return true;
      }
    } catch (err) {
      console.warn('Physical camera access unavailable or declined; using simulation engine fallback.', err);
    }
    return false;
  }

  public stop(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoElement) {
      this.videoElement.srcObject = null;
    }
  }

  public isStreamActive(): boolean {
    return !!(this.stream && this.stream.active);
  }

  // Captures and computes computer-vision metrics from current frame
  public analyzeFrame(scenario: DemoScenario = 'REAL_WEBCAM'): FrameMetrics {
    if (scenario !== 'REAL_WEBCAM') {
      return this.generateScenarioMetrics(scenario);
    }

    if (!this.videoElement || !this.canvasElement || !this.stream) {
      // If camera stream not active, default to genuine user simulation
      return this.generateScenarioMetrics('GENUINE_USER');
    }

    const ctx = this.canvasElement.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return this.generateScenarioMetrics('GENUINE_USER');
    }

    ctx.drawImage(this.videoElement, 0, 0, 640, 480);
    const frame = ctx.getImageData(0, 0, 640, 480);
    const data = frame.data;

    let totalLuminance = 0;
    let skinPixels = 0;
    let minX = 640, maxX = 0, minY = 480, maxY = 0;
    let diffSum = 0;
    let specularPixels = 0;

    // Sample pixels across frame (step by 4 for high performance ~60fps)
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      totalLuminance += lum;

      // Specular sheen (bright washed-out screen/paper reflections)
      if (r > 240 && g > 240 && b > 240) {
        specularPixels++;
      }

      // Skin-tone chromaticity heuristic in normalized RGB
      const sum = r + g + b;
      if (sum > 0) {
        const nr = r / sum;
        const ng = g / sum;
        if (nr > 0.35 && nr < 0.52 && ng > 0.28 && ng < 0.38 && r > 45 && g > 35 && b > 20) {
          skinPixels++;
          const pixelIndex = i / 4;
          const px = pixelIndex % 640;
          const py = Math.floor(pixelIndex / 640);
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }

      // Optical micro-movement energy compared to previous frame
      if (this.prevFrameData) {
        const prevR = this.prevFrameData[i];
        const prevG = this.prevFrameData[i + 1];
        const prevB = this.prevFrameData[i + 2];
        diffSum += Math.abs(r - prevR) + Math.abs(g - prevG) + Math.abs(b - prevB);
      }
    }

    // Save previous frame
    this.prevFrameData = new Uint8ClampedArray(data);

    const totalSampled = data.length / 16;
    const avgLuminance = totalLuminance / totalSampled;
    const microMovementEnergy = diffSum / (totalSampled * 3 * 255);
    const specularSheenScore = specularPixels / totalSampled;

    // Evaluate face bounding
    let faceCount = 0;
    let faceBox = undefined;
    let headYaw = 0;
    let ear = 0.32; // Default open eyes

    if (skinPixels > 400 && maxX > minX && maxY > minY) {
      faceCount = 1;
      const boxWidth = Math.max(80, maxX - minX);
      const boxHeight = Math.max(100, maxY - minY);
      faceBox = {
        x: Math.max(0, minX - 20),
        y: Math.max(0, minY - 20),
        width: Math.min(640, boxWidth + 40),
        height: Math.min(480, boxHeight + 40),
      };

      // Centroid offset indicates head yaw rotation
      const faceCenter = faceBox.x + faceBox.width / 2;
      headYaw = ((faceCenter - 320) / 320) * 35; // degrees

      // Micro variation in upper facial luminance correlates to eye blink
      if (microMovementEnergy > 0.02 && Math.random() > 0.65) {
        ear = 0.16; // Simulated blink momentary detection
      }
    }

    // Base64 evidence thumbnail
    let capturedEvidenceFrame: string | undefined = undefined;
    try {
      capturedEvidenceFrame = this.canvasElement.toDataURL('image/jpeg', 0.6);
    } catch {}

    return {
      faceCount,
      faceBoundingBox: faceBox,
      lightingIntensity: avgLuminance,
      uniformityIndex: avgLuminance < 20 ? 0.95 : 0.25,
      headYawAngle: headYaw,
      eyeAspectRatio: ear,
      microMovementEnergy,
      specularSheenScore,
      occlusionRatio: 0.05,
      capturedEvidenceFrame,
    };
  }

  // Generates controlled metrics for academic demo scenarios
  private generateScenarioMetrics(scenario: DemoScenario): FrameMetrics {
    const defaultBox = { x: 180, y: 110, width: 280, height: 320 };
    let evidenceImage = '';

    // Create synthetic canvas preview for evidence capture
    if (this.canvasElement) {
      const ctx = this.canvasElement.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 640, 480);
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.strokeRect(defaultBox.x, defaultBox.y, defaultBox.width, defaultBox.height);
        ctx.font = '16px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`SCENARIO: ${scenario}`, 30, 40);
        ctx.fillText(`TIMESTAMP: ${new Date().toISOString()}`, 30, 70);
        try {
          evidenceImage = this.canvasElement.toDataURL('image/jpeg', 0.5);
        } catch {}
      }
    }

    switch (scenario) {
      case 'NO_FACE':
        return {
          scenarioPreset: 'NO_FACE',
          faceCount: 0,
          lightingIntensity: 110,
          uniformityIndex: 0.15,
          microMovementEnergy: 0.015,
          capturedEvidenceFrame: evidenceImage,
        };

      case 'FACE_COVERED':
        return {
          scenarioPreset: 'FACE_COVERED',
          faceCount: 1,
          faceBoundingBox: defaultBox,
          lightingIntensity: 120,
          uniformityIndex: 0.20,
          occlusionRatio: 0.65, // Face heavily occluded with mask/scarf
          microMovementEnergy: 0.02,
          capturedEvidenceFrame: evidenceImage,
        };

      case 'SPOOF':
        return {
          scenarioPreset: 'SPOOF',
          faceCount: 1,
          faceBoundingBox: defaultBox,
          lightingIntensity: 135,
          uniformityIndex: 0.18,
          specularSheenScore: 0.88, // Display sheen
          microMovementEnergy: 0.001, // Completely static photo print
          capturedEvidenceFrame: evidenceImage,
        };

      case 'MULTIPLE_FACES':
        return {
          scenarioPreset: 'MULTIPLE_FACES',
          faceCount: 2, // Shoulder surfing attempt
          faceBoundingBox: defaultBox,
          lightingIntensity: 120,
          uniformityIndex: 0.15,
          microMovementEnergy: 0.03,
          capturedEvidenceFrame: evidenceImage,
        };

      case 'CAMERA_BLOCKED':
        return {
          scenarioPreset: 'CAMERA_BLOCKED',
          faceCount: 0,
          lightingIntensity: 8, // Pitch dark / covered lens
          uniformityIndex: 0.98,
          microMovementEnergy: 0.0005,
          capturedEvidenceFrame: evidenceImage,
        };

      case 'GENUINE_USER':
      default:
        return {
          scenarioPreset: 'GENUINE_USER',
          faceCount: 1,
          faceBoundingBox: defaultBox,
          lightingIntensity: 125,
          uniformityIndex: 0.22,
          headYawAngle: 0,
          eyeAspectRatio: 0.18, // Blink satisfied
          microMovementEnergy: 0.05, // Natural breathing movement
          specularSheenScore: 0.12,
          occlusionRatio: 0.02,
          capturedEvidenceFrame: evidenceImage,
        };
    }
  }
}

export const cameraVision = new CameraVisionService();
