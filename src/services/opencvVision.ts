import cv from '@techstark/opencv-js';

export interface DetectionResult {
  faceStatus: 'NO_FACE' | 'FACE_DETECTED' | 'MULTIPLE_FACES';
  faceCount: number;
  faceRect?: { x: number; y: number; width: number; height: number };
  riskScore: number;
  guidance: string;
  lighting: number;
  uniformity: number;
  opencvActive: boolean;
}

class OpenCVVisionService {
  private stream: MediaStream | null = null;
  private classifier: any = null;
  private isClassifierLoaded = false;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private isOpenCvReady = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 640;
    this.canvas.height = 480;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.initOpenCV();
  }

  // Initialize OpenCV and load Haar Cascade
  public async initOpenCV(): Promise<boolean> {
    if (this.isOpenCvReady && this.isClassifierLoaded) return true;

    try {
      // Fetch the pre-trained Haar Cascade XML from public directory
      const res = await fetch('/haarcascade_frontalface_default.xml');
      if (!res.ok) {
        console.warn('Could not fetch haarcascade XML from /haarcascade_frontalface_default.xml');
        return false;
      }
      const buffer = await res.arrayBuffer();
      const data = new Uint8Array(buffer);

      // Load into OpenCV virtual filesystem
      try {
        (cv as any).FS_unlink('/haarcascade_frontalface_default.xml');
      } catch (e) {
        // file doesn't exist yet, ignore
      }
      (cv as any).FS_createDataFile('/', 'haarcascade_frontalface_default.xml', data, true, false, false);

      this.classifier = new cv.CascadeClassifier();
      const loaded = this.classifier.load('haarcascade_frontalface_default.xml');
      if (loaded) {
        this.isClassifierLoaded = true;
        this.isOpenCvReady = true;
        console.log('OpenCV Haar Cascade Face Classifier loaded successfully');
        return true;
      } else {
        console.warn('OpenCV classifier.load returned false');
        return false;
      }
    } catch (err) {
      console.warn('OpenCV init warning:', err);
      return false;
    }
  }

  // Request user camera access with robust fallbacks
  public async startCamera(videoElement: HTMLVideoElement): Promise<{ success: boolean; error?: string }> {
    this.stopCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        success: false,
        error: 'Camera access is required for security verification, but the camera API is not supported in this browser. Please use a modern browser (Chrome, Edge, Firefox, Safari).',
      };
    }

    let stream: MediaStream | null = null;

    // Attempt 1: Standard front-facing user camera with optimal resolution
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
    } catch (primaryErr: any) {
      console.warn('Primary camera constraints failed, attempting basic { video: true } fallback...', primaryErr);

      // If user explicitly denied permission, do not retry constraints
      if (primaryErr.name === 'NotAllowedError' || primaryErr.name === 'PermissionDeniedError') {
        return {
          success: false,
          error: 'Camera permission was denied. Please allow camera access in your browser prompt or URL bar settings to proceed with ATM security verification.',
        };
      }

      // Attempt 2: Unconstrained video fallback (works with external webcams, virtual cams, etc.)
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      } catch (fallbackErr: any) {
        console.error('All camera initialization attempts failed:', fallbackErr);
        let errorMsg = 'Camera access is required for security verification.';
        if (fallbackErr.name === 'NotAllowedError' || fallbackErr.name === 'PermissionDeniedError') {
          errorMsg = 'Camera permission was denied. Please click the camera icon in your browser address bar and select "Allow", then click Try Again.';
        } else if (fallbackErr.name === 'NotFoundError' || fallbackErr.name === 'DevicesNotFoundError') {
          errorMsg = 'No camera device was detected on your laptop or system. A working camera is strictly required for ATM security verification.';
        } else if (fallbackErr.name === 'NotReadableError' || fallbackErr.name === 'TrackStartError') {
          errorMsg = 'Your camera is currently in use by another program (e.g. Zoom, Teams, Meet). Please close that application and click Try Again.';
        } else if (fallbackErr.name === 'OverconstrainedError') {
          errorMsg = 'The requested camera video resolution is not supported by your camera hardware.';
        } else {
          errorMsg = `Camera error: ${fallbackErr.message || 'Unable to access camera'}. Please grant permission.`;
        }
        return { success: false, error: errorMsg };
      }
    }

    if (!stream) {
      return { success: false, error: 'Could not acquire video stream from camera device.' };
    }

    try {
      this.stream = stream;
      videoElement.srcObject = stream;
      videoElement.setAttribute('autoplay', 'true');
      videoElement.setAttribute('playsinline', 'true');
      videoElement.setAttribute('muted', 'true');
      videoElement.muted = true;
      await videoElement.play();

      // Ensure OpenCV classifier is ready in background
      if (!this.isClassifierLoaded) {
        this.initOpenCV();
      }

      return { success: true };
    } catch (playErr: any) {
      console.error('Error starting video playback:', playErr);
      return {
        success: false,
        error: 'Camera stream acquired, but video playback was prevented by browser policy. Click anywhere to allow video playback.',
      };
    }
  }

  // Stop camera tracks cleanly
  public stopCamera(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
  }

  // Capture current camera video frame as Base64 JPEG
  public captureFrame(video: HTMLVideoElement): string {
    if (!this.canvas || !this.ctx || video.videoWidth === 0) return '';
    this.canvas.width = video.videoWidth || 640;
    this.canvas.height = video.videoHeight || 480;
    this.ctx.drawImage(video, 0, 0, this.canvas.width, this.canvas.height);
    return this.canvas.toDataURL('image/jpeg', 0.85);
  }

  // Process live camera frame with OpenCV Face Detection
  public processFrame(video: HTMLVideoElement): DetectionResult {
    if (!this.canvas || !this.ctx || video.readyState < 2 || video.videoWidth === 0) {
      return {
        faceStatus: 'NO_FACE',
        faceCount: 0,
        riskScore: 75,
        guidance: 'Please look at the camera.',
        lighting: 100,
        uniformity: 0.3,
        opencvActive: false,
      };
    }

    const width = video.videoWidth;
    const height = video.videoHeight;
    this.canvas.width = width;
    this.canvas.height = height;

    this.ctx.drawImage(video, 0, 0, width, height);

    // Analyze Lighting & Uniformity on frame
    const imgData = this.ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    let totalLuma = 0;
    const sampleStep = 8;
    let count = 0;

    for (let i = 0; i < data.length; i += 4 * sampleStep) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      totalLuma += 0.299 * r + 0.587 * g + 0.114 * b;
      count++;
    }
    const avgLuma = count > 0 ? totalLuma / count : 120;

    // Check if camera is covered / pitch black
    if (avgLuma < 12) {
      return {
        faceStatus: 'NO_FACE',
        faceCount: 0,
        riskScore: 95,
        guidance: 'Camera appears covered or dark. Please ensure good lighting.',
        lighting: avgLuma,
        uniformity: 0.98,
        opencvActive: this.isClassifierLoaded,
      };
    }

    // Run OpenCV Face Detection if classifier is ready
    if (this.isClassifierLoaded && this.classifier) {
      try {
        const src = cv.imread(this.canvas);
        const gray = new cv.Mat();
        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);

        const faces = new cv.RectVector();
        const minSize = new cv.Size(Math.floor(width * 0.15), Math.floor(height * 0.15));
        const maxSize = new cv.Size(Math.floor(width * 0.9), Math.floor(height * 0.9));

        // OpenCV detectMultiScale
        this.classifier.detectMultiScale(gray, faces, 1.15, 3, 0, minSize, maxSize);

        const faceCount = faces.size();
        let faceRect: { x: number; y: number; width: number; height: number } | undefined = undefined;

        if (faceCount > 0) {
          const rect = faces.get(0);
          faceRect = {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          };
        }

        // Clean up WebAssembly memory
        src.delete();
        gray.delete();
        faces.delete();

        // Evaluate Results
        if (faceCount === 0) {
          return {
            faceStatus: 'NO_FACE',
            faceCount: 0,
            riskScore: 75,
            guidance: 'Please look at the camera.',
            lighting: avgLuma,
            uniformity: 0.25,
            opencvActive: true,
          };
        }

        if (faceCount > 1) {
          return {
            faceStatus: 'MULTIPLE_FACES',
            faceCount,
            riskScore: 91,
            guidance: 'Please ensure only one person is in front of the ATM.',
            lighting: avgLuma,
            uniformity: 0.25,
            opencvActive: true,
          };
        }

        // Single Face Detected
        return {
          faceStatus: 'FACE_DETECTED',
          faceCount: 1,
          faceRect,
          riskScore: 18,
          guidance: 'Face detected',
          lighting: avgLuma,
          uniformity: 0.22,
          opencvActive: true,
        };
      } catch (cvErr) {
        console.warn('OpenCV detectMultiScale execution error:', cvErr);
      }
    }

    // Robust Fallback Color/Luminance Contour Face Estimator (if OpenCV XML is compiling)
    const fallbackResult = this.estimateFaceFallback(imgData, width, height, avgLuma);
    return fallbackResult;
  }

  // Fast skin-chrominance fallback for instant response while WebAssembly initializes
  private estimateFaceFallback(
    imgData: ImageData,
    width: number,
    height: number,
    avgLuma: number
  ): DetectionResult {
    const data = imgData.data;
    let skinPixelCount = 0;
    let minX = width, maxX = 0, minY = height, maxY = 0;

    const step = 4;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        // Normalized RGB skin tone detector (Kovacs & Peer model)
        const isSkin =
          r > 95 &&
          g > 40 &&
          b > 20 &&
          r - g > 15 &&
          r > b &&
          r - b > 15 &&
          Math.max(r, g, b) - Math.min(r, g, b) > 15;

        if (isSkin) {
          skinPixelCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const totalSamples = (width / step) * (height / step);
    const skinRatio = skinPixelCount / totalSamples;

    if (skinRatio < 0.05) {
      return {
        faceStatus: 'NO_FACE',
        faceCount: 0,
        riskScore: 75,
        guidance: 'Please look at the camera.',
        lighting: avgLuma,
        uniformity: 0.25,
        opencvActive: false,
      };
    }

    if (skinRatio > 0.65) {
      return {
        faceStatus: 'MULTIPLE_FACES',
        faceCount: 2,
        riskScore: 91,
        guidance: 'Please ensure only one person is in front of the ATM.',
        lighting: avgLuma,
        uniformity: 0.3,
        opencvActive: false,
      };
    }

    return {
      faceStatus: 'FACE_DETECTED',
      faceCount: 1,
      faceRect: {
        x: minX,
        y: minY,
        width: Math.max(80, maxX - minX),
        height: Math.max(100, maxY - minY),
      },
      riskScore: 18,
      guidance: 'Face detected',
      lighting: avgLuma,
      uniformity: 0.22,
      opencvActive: false,
    };
  }
}

export const opencvVision = new OpenCVVisionService();
