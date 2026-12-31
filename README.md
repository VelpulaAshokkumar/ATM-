# 🛡️ APEX BANK — Smart ATM AI Security & Fraud Prevention System

An enterprise-grade, AI-powered Smart ATM kiosk application with **Pre-PIN Biometric Face & Liveness Verification**, **Automated Twilio SMS Transaction & Fraud Alerts**, and a real-time **Bank Security Operations Center (SOC) Admin Dashboard**.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19.0-61dafb.svg)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-v4.0-38bdf8.svg)](https://tailwindcss.com/)
[![MediaPipe](https://img.shields.io/badge/Google-MediaPipe_Vision-orange.svg)](https://developers.google.com/mediapipe)
[![Twilio](https://img.shields.io/badge/Twilio-SMS_API-red.svg)](https://www.twilio.com/)
[![Express](https://img.shields.io/badge/Backend-Express.js-lightgrey.svg)](https://expressjs.com/)

---

## 📌 Table of Contents
1. [Overview & Problem Statement](#-overview--problem-statement)
2. [Key Capabilities](#-key-capabilities)
3. [End-to-End System Architecture](#-end-to-end-system-architecture)
4. [Pre-PIN Biometric Security Gate](#-pre-pin-biometric-security-gate)
5. [Codebase & Directory Structure](#-codebase--directory-structure)
6. [API Specification](#-api-specification)
7. [Default Demo Accounts & Test Credentials](#-default-demo-accounts--test-credentials)
8. [Setup & Installation](#-setup--installation)
9. [Twilio SMS Integration Guide](#-twilio-sms-integration-guide)
10. [Security & Compliance Highlights](#-security--compliance-highlights)

---

## 💡 Overview & Problem Statement

Traditional automated teller machines (ATMs) rely strictly on **Card + PIN (Knowledge Factor)**. This vulnerability vector exposes banks and account holders to:
* **ATM Card Skimming & Cloning**: Magnetic stripe theft combined with hidden pinhole cameras.
* **Shoulder Surfing**: Attackers watching over a customer's shoulder to capture their 4-digit PIN.
* **Coercion & Physical Theft**: Attackers forcing account holders to disclose their PIN.
* **Photo & Tablet Spoofing**: Presenting printed photographs or tablet screens to trick rudimentary face detectors.

**APEX BANK Smart ATM** solves these vulnerabilities by placing an **AI Security Gate between Card Insertion and PIN Entry**:
1. The ATM locks PIN pad entry until biometric facial landmarks (478 3D points) and live human liveness (depth convexity + natural blink frequency) are validated.
2. If multiple faces are detected (shoulder surfing), the session immediately locks and alerts the customer.
3. If a printed photo or screen replay is detected (near-zero 3D depth / absence of natural blinks), transaction authorization is denied.
4. Upon successful transaction or security breach, real-time SMS alerts are dispatched to the customer's mobile number via the Twilio API, while photo evidence is forensically archived in the Bank SOC Admin console.

---

## 🚀 Key Capabilities

### 1. Dual Camera Vision Engine
* **Physical Webcam Mode**: Directly accesses the user's laptop, terminal, or USB camera with hardware autoconfiguration (`facingMode: 'user'`, aspect-ratio normalization, lens obstruction luminance analyzer).
* **Virtual CCTV Security Feed (Demo)**: A built-in high-definition animated ATM CCTV video generator with natural head motion, blink simulation, and UTC timestamp overlays. Allows complete functional testing in restricted browser environments or devices without webcam hardware.

### 2. Google MediaPipe 478 3D Facial Landmark Tracking
* Evaluates 478 distinct facial topology points using WebAssembly (WASM) and WebGL GPU acceleration.
* Computes real-time head pose orientation (Yaw, Pitch, Roll angles).
* Verifies anthropometric facial symmetry (Eye-to-face ratio, inter-pupillary distance, facial aspect ratio).
* Includes an optional **Debug Mesh Overlay** toggle showing real-time wireframe contours across eyes, nose bridge, lips, and facial boundaries.

### 3. Multi-Vector Anti-Spoofing & Liveness Detection
* **3D Depth Convexity**: Measures Z-coordinate differential between facial extremes (tragus/cheeks) and the nasal tip. Flat surfaces (printed photos / phone screens) produce near-zero convexity and trigger liveness challenges.
* **Organic Blink Verification**: Tracks left and right Eye Aspect Ratios (EAR) and facial blendshapes (`eyeBlinkLeft`, `eyeBlinkRight`) to ensure natural human eye closure cycles.
* **Multi-Frame Temporal Stability**: Requires 5 consecutive stable, non-jittered frames to eliminate transient artifacts and false positives.

### 4. Threat & Anomaly Detection
* **Shoulder Surfing Detection**: Triggers an alert when more than one person enters the camera frame.
* **Camera Obstruction Guard**: Samples frame luminance across the sensor. Dark frames or fingers covering the lens immediately freeze the security gate.
* **PIN Lockout & Brute Force Prevention**: Tracks consecutive incorrect PIN attempts, locking the card after 3 failures.

### 5. Automated Twilio SMS Alerts
* Direct integration with Twilio's Programmable Messaging REST API.
* Sends real-time withdrawal alerts including masked account number, ATM terminal ID, dispensed amount, remaining balance, and security status.
* Built-in fallback engine provides safe simulation with delivery diagnostics if live SMS credentials are not configured or trial restrictions apply.

### 6. Bank SOC Admin & Forensic Audit Dashboard
* Full security operations console with live event stream.
* High-resolution **Forensic Evidence Inspector** displaying captured camera snapshots taken at the exact moment of biometric verification.
* Comprehensive audit trail linking transaction IDs, session IDs, card references, risk scores, and SMS provider response payloads.

---

## 🏗️ End-to-End System Architecture

```
                                      ┌────────────────────────────────────────┐
                                      │              USER BROWSER              │
                                      │                                        │
                                      │  ┌──────────────────────────────────┐  │
                                      │  │  ATM Terminal UI (SimpleATM.tsx) │  │
                                      │  └─────────────────┬────────────────┘  │
                                      │                    │                   │
                                      │  ┌─────────────────▼────────────────┐  │
                                      │  │  MediaPipe Vision Service (478)  │  │
                                      │  │  - 3D Landmark Mesh              │  │
                                      │  │  - Yaw/Pitch/Roll Pose Engine    │  │
                                      │  │  - Depth Convexity Liveness      │  │
                                      │  └─────────────────┬────────────────┘  │
                                      └────────────────────┼───────────────────┘
                                                           │ POST /api/security/evaluate
                                                           │ (Base64 JPEG + Frame Metrics)
                                                           ▼
┌──────────────────────────────────────────────────────────────────────────────────────┐
│                              EXPRESS APPLICATION SERVER                              │
│                                                                                      │
│   ┌──────────────────────────┐    ┌──────────────────────────┐    ┌───────────────┐  │
│   │ Security Decision Engine │───▶│ In-Memory ACID Database  │───▶│ Disk Evidence │  │
│   │ - Multi-threat Scorer    │    │ - Customers & Accounts   │    │ Storage       │  │
│   │ - Liveness & Anti-Spoof  │    │ - Cards & SHA-256 PINs   │    │ (/public/     │  │
│   │ - Risk Index Calculator  │    │ - Security Audit Logs    │    │  evidence/)   │  │
│   └─────────────┬────────────┘    └──────────────────────────┘    └───────────────┘  │
│                 │                                                                    │
│                 ▼                                                                    │
│   ┌──────────────────────────┐                                                       │
│   │    Twilio SMS Service    │────────────────────────────┐                          │
│   │  (sendTransactionSMS)    │                            │                          │
│   └──────────────────────────┘                            │                          │
└───────────────────────────────────────────────────────────┼──────────────────────────┘
                                                            │ Twilio REST API
                                                            ▼
                                                ┌───────────────────────┐
                                                │   Customer Phone      │
                                                │   (SMS Alert Receipt) │
                                                └───────────────────────┘
```

---

## 🔬 Pre-PIN Biometric Security Gate

```
[Customer Inserts Card / Enters Account]
                 │
                 ▼
     [Session Initialized] (State: AI_SECURITY_SCANNING)
                 │
                 ▼
     [Camera Stream Started] (Physical Webcam or Virtual CCTV)
                 │
                 ├── 1. Lens Obstruction Check (Average Luma < 14 -> BLOCKED)
                 ├── 2. Face Count Check (Faces == 0 -> PROMPT | Faces > 1 -> THREAT BLOCKED)
                 ├── 3. 478 Landmark Topology Check (Degenerate / Missing Points -> RETRY)
                 ├── 4. Face Centering & Size (Area Ratio 0.05 - 0.75 -> OK)
                 ├── 5. Head Rotation (Yaw <= 28°, Pitch <= 30° -> OK)
                 ├── 6. 3D Depth Convexity (Nose Z vs Cheeks Z > 0.008 -> OK)
                 └── 7. Multi-Frame Stability (5 consecutive verified frames + natural blink)
                 │
                 ▼
     [Security Gate Passed] (Risk Score <= 25%)
                 │
                 ▼
     [Evidence Captured & Stored to SOC Disk]
                 │
                 ▼
     [PIN Pad Unlocked] (State: PIN_ENTRY)
                 │
                 ▼
     [Cash Withdrawal & Real-Time SMS Dispatch]
```

---

## 📂 Codebase & Directory Structure

```
├── server.ts                       # Express server, REST endpoints, and Vite middleware
├── server/
│   ├── database.ts                 # In-memory database with ACID seed accounts, cards, & ATMs
│   ├── ai/
│   │   ├── SecurityDecisionEngine.ts # Evaluates face metrics, risk score, and gate decisions
│   │   ├── FaceDetector.ts         # Server-side face validation heuristics
│   │   ├── LivenessDetector.ts     # Anti-spoofing and blink verification
│   │   ├── SpoofDetector.ts        # Texture and screen reflection detector
│   │   ├── VisibilityDetector.ts   # Lighting, contrast, and occlusion checks
│   │   └── types.ts                # TypeScript interfaces for security metrics
│   └── sms/
│       └── smsService.ts           # Twilio SMS dispatch, phone formatting, & simulation fallback
├── src/
│   ├── App.tsx                     # Main application shell with ATM / Admin view switching
│   ├── main.tsx                    # React 19 root bootstrap
│   ├── index.css                   # Global Tailwind CSS v4 styling rules
│   ├── components/
│   │   ├── atm/
│   │   │   ├── SimpleATM.tsx       # Core ATM Kiosk interface (Card, Biometric, PIN, Cash, Receipt)
│   │   │   └── ATMTerminal.tsx     # Extended multi-scenario kiosk interface
│   │   ├── admin/
│   │   │   └── AdminDashboard.tsx  # Bank SOC Admin console with forensic photo evidence viewer
│   │   ├── notifications/
│   │   │   └── CustomerMobileAlerts.tsx # Simulated mobile SMS recipient inbox
│   │   └── scenarios/
│   │       └── ScenarioBar.tsx     # One-click demo security scenario launcher
│   ├── services/
│   │   ├── mediapipeVision.ts      # MediaPipe Face Landmarker, Virtual CCTV generator, & Landmark drawer
│   │   ├── opencvVision.ts         # Fallback OpenCV Haar Cascade detector
│   │   └── cameraVision.ts         # Frame analyzer and canvas sampling
│   ├── types/
│   │   ├── atm.ts                  # ATM stage, transaction, and scenario types
│   │   └── database.ts             # Shared database entity interfaces
│   └── utils/
│       └── audio.ts                # Web Audio API synthesizer for realistic ATM sounds
├── public/
│   ├── models/
│   │   └── face_landmarker.task    # Google MediaPipe binary model bundle
│   ├── wasm/                       # MediaPipe WebAssembly execution engine
│   └── security-evidence/          # On-disk directory for captured security photos
├── package.json                    # Project dependencies and npm scripts
├── tsconfig.json                   # TypeScript compiler configuration
├── vite.config.ts                  # Vite build tool setup with Tailwind CSS plugin
└── .env.example                    # Environment variable template
```

---

## 🔌 API Specification

### 1. Start ATM Session
* **Route**: `POST /api/card/start`
* **Body**:
  ```json
  { "cardNumberOrAccount": "109283746512" }
  ```
* **Response**:
  ```json
  {
    "sessionId": "ATM_SESSION_1791363481461_574",
    "customerName": "Aditya Sharma",
    "accountNumberMasked": "XXXXX46512",
    "cardReference": "**** **** **** 4829",
    "atmId": "ATM001"
  }
  ```

### 2. Biometric Security Gate Evaluation
* **Route**: `POST /api/security/evaluate`
* **Body**:
  ```json
  {
    "sessionId": "ATM_SESSION_...",
    "imageBase64": "data:image/jpeg;base64,...",
    "frameMetrics": {
      "faceCount": 1,
      "faceDetected": true,
      "landmarkStatus": "VALID",
      "visibilityStatus": "GOOD",
      "stableFramesCount": 5,
      "lightingIntensity": 130,
      "uniformityIndex": 0.08,
      "isLiveBlinkDetected": true,
      "headYawAngle": 0.5,
      "livenessScore": 0.98,
      "spoofScore": 0.02
    }
  }
  ```
* **Response**:
  ```json
  {
    "finalDecision": "VERIFIED",
    "riskScore": 18,
    "gatePassed": true,
    "reasons": ["MediaPipe facial landmarks (478 points) validated successfully."]
  }
  ```

### 3. Verify PIN
* **Route**: `POST /api/auth/pin`
* **Body**:
  ```json
  {
    "sessionId": "ATM_SESSION_...",
    "pin": "4829"
  }
  ```
* **Response**:
  ```json
  {
    "success": true,
    "message": "PIN verified successfully.",
    "balance": 45000
  }
  ```

### 4. Execute Cash Withdrawal
* **Route**: `POST /api/atm/withdraw`
* **Body**:
  ```json
  {
    "sessionId": "ATM_SESSION_...",
    "amount": 5000
  }
  ```
* **Response**:
  ```json
  {
    "success": true,
    "transactionId": "TXN_78912345",
    "amount": 5000,
    "remainingBalance": 40000,
    "smsStatus": "SENT",
    "smsMessage": "APEX BANK: Rs. 5,000 debited from XXXXX46512 at ATM001..."
  }
  ```

### 5. Get Security Events & Audit Trail
* **Route**: `GET /api/security/events`
* **Response**: Returns an array of historical security logs with severity tags (`INFO`, `WARNING`, `CRITICAL`), biometric scores, and timestamps.

---

## 👥 Default Demo Accounts & Test Credentials

The database initializes with two pre-configured customer profiles for testing:

| Customer Name | Account Number | Card Number | PIN | Balance | Mobile Number |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Aditya Sharma** | `109283746512` | `4532789123454829` | **`4829`** | ₹45,000 | `+91 8639149075` |
| **Priya Narayanan** | `984521039485` | `5424981276341234` | **`1234`** | ₹82,500 | `+91 9123456789` |

> 💡 **Tip**: On the ATM Welcome screen, you can click on the demo card badges to auto-fill the card number instantly.

---

## 🧪 Testing with Various Inputs & Scenarios

The system includes two complementary testing modes to allow your team to test the application with various inputs:

### Mode 1: Interactive ATM Kiosk (`ATM Kiosk` Tab)
Test the real-world customer journey with live edge cases:
1. **Camera Modes**:
   * **Physical Webcam**: Uses your actual device camera with real-time MediaPipe 478-point landmark tracking.
   * **Virtual CCTV Feed**: Simulated biometric CCTV feed with organic blinking and depth movement (ideal for testing in browser sandboxes or without webcams).
2. **Account & Card Inputs**:
   * Enter pre-configured card numbers (`4532789123454829` or `5424981276341234`).
   * Test unregistered/invalid account numbers to verify bank rejection handling.
3. **PIN Authentication Inputs**:
   * **Valid PIN**: Unlocks the ATM main menu and balance.
   * **Incorrect PIN**: Decrements remaining attempts and tests card lockout after 3 consecutive failures.
4. **Cash Withdrawal Inputs**:
   * Quick Cash options (₹500, ₹1,000, ₹2,000, ₹5,000, ₹10,000).
   * Custom amounts (e.g., ₹25,000).
   * Over-balance amounts (e.g., ₹999,999) to verify NSF (Non-Sufficient Funds) protection.
5. **Customer SMS Alerts**:
   * Real SMS delivery to mobile phones when Twilio credentials are provided.
   * Instant in-app simulation logs when running in local or trial environments.

### Mode 2: Test Scenarios Lab (`Test Scenarios Lab` Tab)
One-click academic security testbed evaluating 6 distinct security states:
* **Demo 1: Genuine User** — Face centered, natural blink detected, depth verified -> **PIN Unlocked**.
* **Demo 2: No Face** — Camera detects empty frame -> Prompts customer to face camera, **PIN Locked**.
* **Demo 3: Face Covered** — Customer wearing mask or hands covering face -> **Access Denied**.
* **Demo 4: Fake Photo / Spoof** — 2D flat paper photo or phone replay -> Spoof detected, **Blocked & Alerted**.
* **Demo 5: Multiple Faces** — Shoulder surfing threat detected -> **PIN Locked**, alert recorded.
* **Demo 6: Camera Blocked** — Sensor obstruction / total darkness -> **Security Failure**.

### Mode 3: Bank Admin & SOC Dashboard (`Bank Admin & SOC` Tab)
Review all audit logs and forensic evidence produced by your tests:
* Live timeline of all transactions and biometric events.
* Captured camera snapshots preserved for forensic review.
* Twilio SMS dispatch delivery statuses and provider IDs.

---

## 💻 Setup & Installation

### Prerequisites
* **Node.js**: v18.0.0 or higher
* **npm**: v9.0.0 or higher

### 1. Clone the Repository
```bash
git clone https://github.com/YOUR_USERNAME/smart-atm-security.git
cd smart-atm-security
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy the template file to `.env`:
```bash
cp .env.example .env
```
Open `.env` and configure your settings (optional if running in simulation mode):
```env
PORT=3000
SMS_PROVIDER=TWILIO
TWILIO_ACCOUNT_SID=your_account_sid
TWILIO_AUTH_TOKEN=your_auth_token
TWILIO_PHONE_NUMBER=your_twilio_number
```

### 4. Run Development Server
```bash
npm run dev
```
Open your browser and navigate to `http://localhost:3000`.

### 5. Build for Production
```bash
npm run build
npm start
```

---

## 📱 Twilio SMS Integration Guide

1. Log in to the [Twilio Console](https://console.twilio.com/).
2. Obtain your **Account SID** and **Auth Token** from the dashboard.
3. Obtain a Twilio phone number with SMS capabilities (e.g., `+1863...`).
4. Add the credentials to your `.env` file:
   ```env
   TWILIO_ACCOUNT_SID=ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
   TWILIO_AUTH_TOKEN=your_token_here
   TWILIO_PHONE_NUMBER=+1863XXXXXXX
   ```
5. **Trial Account Note**:
   * If your Twilio account is in **Trial Mode**, recipient phone numbers must be added to your **Verified Caller IDs** in the Twilio Console before messages can be delivered.
   * If sending to Indian phone numbers (`+91`), carrier and TRAI DLT regulations apply. The system will log detailed delivery diagnostics in the Bank Admin Dashboard and safely record simulated deliveries if trial restrictions occur.

---

## 🔒 Security & Compliance Highlights

* **Zero Plain-Text PIN Storage**: PINs are never stored in memory or on disk; they are hashed using salted `SHA-256`.
* **Zero Front-End Secrets**: Twilio API keys, tokens, and backend logic reside strictly on the server (`server/sms/smsService.ts`).
* **Forensic Chain-of-Custody**: Security snapshots taken during verification are tied directly to the `sessionId` and `transactionId` and saved in a non-volatile directory for regulatory compliance.
* **Audio Synthesizer Privacy**: ATM beeps, card motor sounds, and cash counting audio are synthesized client-side via the Web Audio API without downloading external audio files or tracking user clicks.

---

## 📄 License
This project is open-source and available under the [MIT License](LICENSE).
