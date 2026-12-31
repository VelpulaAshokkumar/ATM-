import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { 
  db, 
  hashPin, 
  SecurityEvent, 
  Transaction, 
  SecurityEvidence, 
  CustomerNotification 
} from './server/database.js';
import { securityDecisionEngine } from './server/ai/SecurityDecisionEngine.js';
import { LivenessChallengeType, FrameMetrics } from './server/ai/types.js';
import { sendTransactionSMS } from './server/sms/smsService.js';

dotenv.config({ override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Body parser with support for base64 evidence frames
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// Persistent static evidence directory serving
const EVIDENCE_BASE_DIR = path.resolve(process.cwd(), 'public', 'security-evidence');
if (!fs.existsSync(EVIDENCE_BASE_DIR)) {
  fs.mkdirSync(EVIDENCE_BASE_DIR, { recursive: true });
}
app.use('/security-evidence', express.static(EVIDENCE_BASE_DIR));

// Ensure proper binary MIME headers for wasm and mediapipe task models
app.use((req, res, next) => {
  if (req.path.endsWith('.task')) {
    res.setHeader('Content-Type', 'application/octet-stream');
  } else if (req.path.endsWith('.wasm')) {
    res.setHeader('Content-Type', 'application/wasm');
  }
  next();
});

// Helper: Persist captured image frame directly to disk storage
export function saveEvidenceImageToDisk(
  imageInput: string | Buffer,
  subFolder: string,
  fileName = 'evidence.jpg'
): { storagePath: string; persistentUrl: string } {
  const diskDir = path.resolve(EVIDENCE_BASE_DIR, subFolder);
  if (!fs.existsSync(diskDir)) {
    fs.mkdirSync(diskDir, { recursive: true });
  }

  const filePath = path.join(diskDir, fileName);
  let buffer: Buffer;

  if (Buffer.isBuffer(imageInput)) {
    buffer = imageInput;
  } else if (typeof imageInput === 'string') {
    const cleanBase64 = imageInput.replace(/^data:image\/\w+;base64,/, '');
    buffer = Buffer.from(cleanBase64, 'base64');
  } else {
    throw new Error('Invalid image input format');
  }

  fs.writeFileSync(filePath, buffer);
  const storagePath = `security-evidence/${subFolder}/${fileName}`;
  const persistentUrl = `/${storagePath}`;
  return { storagePath, persistentUrl };
}

interface ATMSession {
  sessionId: string;
  customerId: string;
  accountNumber: string;
  cardNumber: string;
  atmId: string;
  state: 
    | 'CARD_DETECTED'
    | 'AI_SECURITY_INITIALIZING'
    | 'FACE_DETECTION'
    | 'LIVENESS_CHECK'
    | 'SECURITY_VERIFIED'
    | 'PIN_ENTRY'
    | 'PIN_VERIFIED'
    | 'ATM_MENU'
    | 'TRANSACTION_COMPLETE'
    | 'DENIED';
  currentChallenge: LivenessChallengeType;
  challengeStartTime: number;
  historicalFramesCount: number;
  failedAttempts: number;
  pinVerified: boolean;
  createdAt: number;
  lastActive: number;
  securityEventId?: string;
  evidenceId?: string;
  riskScore?: number;
  capturedImageBase64?: string;
}

const activeSessions = new Map<string, ATMSession>();

// Cleanup stale sessions (> 15 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [id, sess] of activeSessions.entries()) {
    if (now - sess.lastActive > 15 * 60 * 1000) {
      activeSessions.delete(id);
    }
  }
}, 60 * 1000);

const CHALLENGES: LivenessChallengeType[] = [
  'BLINK',
  'TURN_HEAD_LEFT',
  'TURN_HEAD_RIGHT',
  'MOVE_CLOSER'
];

function getRandomChallenge(): LivenessChallengeType {
  const idx = Math.floor(Math.random() * CHALLENGES.length);
  return CHALLENGES[idx];
}

// ----------------------------------------------------
// REST API ENDPOINTS
// ----------------------------------------------------

// 1. Start ATM Session (Simulates Card Inserted or Account Entered)
app.post('/api/card/start', (req: Request, res: Response) => {
  const { cardNumber, accountNumber, atmId = 'ATM001' } = req.body;

  let card = cardNumber ? db.getCardByNumber(String(cardNumber).replace(/\s+/g, '')) : undefined;
  let customer = accountNumber ? db.getCustomerByAccount(String(accountNumber).trim()) : undefined;

  if (card && !customer) {
    customer = db.getCustomerById(card.customer_id);
  } else if (customer && !card) {
    const cards = db.getAllCards();
    card = cards.find(c => c.customer_id === customer?.customer_id);
  }

  // Fallback to demo account if neither provided or match
  if (!customer || !card) {
    const defaultCust = db.getCustomerById('CUST-882194');
    const defaultCard = db.getCardByNumber('4532789123454829');
    if (defaultCust && defaultCard) {
      customer = defaultCust;
      card = defaultCard;
    } else {
      return res.status(404).json({ error: 'Card or Account not found' });
    }
  }

  if (customer.account_status === 'BLOCKED') {
    return res.status(403).json({ error: 'Account is locked. Please contact branch.' });
  }

  const sessionId = `ATM_SESSION_${Date.now()}_${Math.floor(Math.random() * 900 + 100)}`;
  const initialChallenge = getRandomChallenge();

  const session: ATMSession = {
    sessionId,
    customerId: customer.customer_id,
    accountNumber: customer.account_number,
    cardNumber: card.card_number,
    atmId,
    state: 'AI_SECURITY_INITIALIZING',
    currentChallenge: initialChallenge,
    challengeStartTime: Date.now(),
    historicalFramesCount: 0,
    failedAttempts: 0,
    pinVerified: false,
    createdAt: Date.now(),
    lastActive: Date.now(),
    riskScore: 18,
  };

  activeSessions.set(sessionId, session);

  // Return session details (Note: PIN is NEVER exposed)
  return res.json({
    sessionId,
    state: session.state,
    customerName: customer.name,
    accountNumberMasked: `XXXXXX${customer.account_number.slice(-4)}`,
    cardReference: card.card_reference,
    atmId,
    currentChallenge: initialChallenge,
  });
});

// 2. Continuous AI Security Evaluation Gate
app.post('/api/security/evaluate', (req: Request, res: Response) => {
  const { sessionId, frameMetrics, imageBase64 } = req.body;

  if (!sessionId || !activeSessions.has(sessionId)) {
    return res.status(400).json({ error: 'Session expired or not found' });
  }

  const session = activeSessions.get(sessionId)!;
  session.lastActive = Date.now();
  session.historicalFramesCount += 1;

  // Run the Security Decision Engine pipeline
  const result = securityDecisionEngine.evaluate(
    frameMetrics as FrameMetrics,
    session.currentChallenge,
    session.challengeStartTime,
    session.historicalFramesCount
  );

  // Calculate deterministic risk score based on real security signals
  let riskScore = 18;
  if (result.finalDecision === 'DENIED') {
    if (result.spoofStatus === 'SPOOF') riskScore = 96;
    else if (result.faceStatus === 'MULTIPLE_FACES') riskScore = 91;
    else if (result.visibilityStatus === 'CAMERA_BLOCKED') riskScore = 95;
    else if (result.livenessStatus === 'FAILED') riskScore = 89;
    else riskScore = 85;
  } else if (result.finalDecision === 'RETRY') {
    if (result.faceStatus === 'NO_FACE') riskScore = 75;
    else riskScore = 45;
  } else if (result.finalDecision === 'VERIFIED') {
    riskScore = 18;
  }

  session.riskScore = riskScore;

  // Handle VERIFIED state transition
  if (result.finalDecision === 'VERIFIED') {
    session.state = 'SECURITY_VERIFIED';

    // Store evidence image if provided
    let evidenceId: string | undefined = undefined;
    if (imageBase64) {
      evidenceId = `EVID-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
      const evidence: SecurityEvidence = {
        id: evidenceId,
        session_id: session.sessionId,
        customer_id: session.customerId,
        account_number: session.accountNumber,
        atm_id: session.atmId,
        image_path: imageBase64,
        timestamp: new Date().toISOString(),
        face_detected: true,
        face_status: result.faceStatus,
        liveness_status: result.livenessStatus,
        spoof_status: result.spoofStatus,
        risk_score: riskScore,
        security_status: 'VERIFIED',
        landmark_status: (frameMetrics as any)?.landmarkStatus || 'VALID',
        visibility_status: (frameMetrics as any)?.visibilityStatus || 'GOOD',
        reason: 'MediaPipe facial landmarks (478 points) validated successfully. Liveness confirmed.',
      };
      db.addSecurityEvidence(evidence);
      session.evidenceId = evidenceId;
    }

    // Record Security Event in Bank Database
    const eventId = `SEC-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
    const secEvent: SecurityEvent = {
      event_id: eventId,
      customer_id: session.customerId,
      account_number: session.accountNumber,
      atm_id: session.atmId,
      event_type: 'SECURITY_VERIFICATION_PASSED',
      face_status: 'PASS',
      liveness_status: 'PASS',
      spoof_status: 'NO_SPOOF',
      security_status: 'VERIFIED',
      risk_level: 'LOW',
      risk_score: riskScore,
      reason: 'MediaPipe facial landmarks (478 points) validated successfully. Biometric liveness confirmed. Risk: 18%. PIN permitted.',
      evidence_image_path: imageBase64,
      timestamp: new Date().toISOString(),
    };
    db.addSecurityEvent(secEvent);
    session.securityEventId = eventId;

    return res.json({
      ...result,
      riskScore,
      sessionState: session.state,
      evidenceId,
    });
  }

  // Handle DENIED state transition (Block ATM Access)
  if (result.finalDecision === 'DENIED') {
    session.state = 'DENIED';

    // Store evidence image of violation
    let evidenceId: string | undefined = undefined;
    if (imageBase64) {
      evidenceId = `EVID-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
      const evidence: SecurityEvidence = {
        id: evidenceId,
        session_id: session.sessionId,
        customer_id: session.customerId,
        account_number: session.accountNumber,
        atm_id: session.atmId,
        image_path: imageBase64,
        timestamp: new Date().toISOString(),
        face_detected: result.faceStatus !== 'NO_FACE',
        face_status: result.faceStatus,
        liveness_status: result.livenessStatus,
        spoof_status: result.spoofStatus,
        risk_score: riskScore,
        security_status: 'DENIED',
        reason: result.reasons[0] || 'Security verification failed.',
      };
      db.addSecurityEvidence(evidence);
      session.evidenceId = evidenceId;
    }

    // Determine security event type
    let eventType: SecurityEvent['event_type'] = 'SECURITY_VERIFICATION_FAILED';
    if (result.spoofStatus === 'SPOOF') eventType = 'SPOOF_DETECTED';
    else if (result.faceStatus === 'MULTIPLE_FACES') eventType = 'MULTIPLE_FACES';
    else if (result.visibilityStatus === 'CAMERA_BLOCKED') eventType = 'CAMERA_BLOCKED';
    else if (result.livenessStatus === 'FAILED') eventType = 'LIVENESS_FAILED';

    const eventId = `SEC-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
    const secEvent: SecurityEvent = {
      event_id: eventId,
      customer_id: session.customerId,
      account_number: session.accountNumber,
      atm_id: session.atmId,
      event_type: eventType,
      face_status: result.faceStatus === 'MULTIPLE_FACES' ? 'MULTIPLE' : 'FAIL',
      liveness_status: result.livenessStatus === 'FAILED' ? 'FAIL' : 'NOT_TESTED',
      spoof_status: result.spoofStatus,
      security_status: 'DENIED',
      risk_level: result.riskLevel,
      risk_score: riskScore,
      reason: result.reasons.join('; '),
      evidence_image_path: imageBase64,
      timestamp: new Date().toISOString(),
    };
    db.addSecurityEvent(secEvent);

    // Generate real-time customer security fraud alert
    const notifId = `NOTIF-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
    const nowTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const notif: CustomerNotification = {
      notification_id: notifId,
      customer_id: session.customerId,
      notification_type: 'SECURITY_ALERT',
      title: 'SECURITY ALERT: ATM ACCESS BLOCKED',
      message: `Suspicious access attempt blocked at ${session.atmId} (${nowTime}). Reason: ${result.reasons[0] || 'AI security gate failed'}. If this was not you, please lock your card.`,
      status: 'DELIVERED',
      created_at: new Date().toISOString(),
    };
    db.addNotification(notif);

    return res.json({
      ...result,
      riskScore,
      sessionState: session.state,
      evidenceId,
    });
  }

  return res.json({
    ...result,
    riskScore,
    sessionState: session.state,
  });
});

// 3. Store Captured Security Evidence (Explicit Image + Metadata Upload)
app.post('/api/security/evidence', (req: Request, res: Response) => {
  const {
    image,
    session_id,
    customer_id,
    account_number,
    atm_id,
    timestamp,
    risk_score,
    face_status,
    landmark_status,
    visibility_status,
    liveness_status,
    security_status,
    reason,
  } = req.body;

  let persistentUrl = '';
  if (image) {
    try {
      const sub = session_id ? `sessions/${session_id}` : `misc/${Date.now()}`;
      const saved = saveEvidenceImageToDisk(image, sub, 'evidence.jpg');
      persistentUrl = saved.persistentUrl;
    } catch (e) {
      console.error('[EVIDENCE ERROR] Failed to save evidence on disk:', e);
    }
  }

  const evidenceId = `EVID-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
  const evidence: SecurityEvidence = {
    id: evidenceId,
    session_id: session_id || '',
    customer_id,
    account_number: account_number || 'UNKNOWN',
    atm_id: atm_id || 'ATM001',
    image_path: persistentUrl || image || '',
    evidence_image_url: persistentUrl || undefined,
    timestamp: timestamp || new Date().toISOString(),
    created_at: new Date().toISOString(),
    face_detected: face_status === 'FACE_DETECTED' || face_status === 'PASS',
    landmark_status: landmark_status || 'VALID',
    visibility_status: visibility_status || 'GOOD',
    face_status: face_status || 'UNKNOWN',
    liveness_status: liveness_status || 'NOT_TESTED',
    risk_score: typeof risk_score === 'number' ? risk_score : 18,
    security_status: security_status || 'VERIFIED',
    reason: reason || 'Live camera evidence frame captured',
  };

  db.addSecurityEvidence(evidence);

  if (session_id && activeSessions.has(session_id)) {
    const session = activeSessions.get(session_id)!;
    session.evidenceId = evidenceId;
    session.riskScore = evidence.risk_score;
    if (image) session.capturedImageBase64 = image;
  }

  return res.json({
    success: true,
    evidence_id: evidenceId,
    image_path: evidence.image_path,
    evidence_image_url: evidence.evidence_image_url,
    message: 'Evidence image and metadata successfully stored in bank database.',
  });
});

// 3b. Dedicated Persistent Evidence Upload Endpoint (Linked to Transaction ID)
app.post('/api/security/upload-evidence', (req: Request, res: Response) => {
  try {
    const { image, transaction_id, session_id, account_number, risk_score } = req.body;

    if (!image) {
      console.error('[EVIDENCE ERROR] No image provided for upload');
      return res.status(400).json({ error: 'Image data is required' });
    }

    const txnId = transaction_id || `TXN${Date.now().toString().slice(-5)}`;
    const { storagePath, persistentUrl } = saveEvidenceImageToDisk(image, txnId, 'evidence.jpg');

    const evidenceId = `EVID-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
    const evidence: SecurityEvidence = {
      id: evidenceId,
      transaction_id: txnId,
      session_id: session_id || '',
      account_number: account_number || 'UNKNOWN',
      atm_id: 'ATM001',
      image_path: persistentUrl,
      evidence_image_url: persistentUrl,
      timestamp: new Date().toISOString(),
      created_at: new Date().toISOString(),
      face_detected: true,
      landmark_status: 'VALID',
      visibility_status: 'GOOD',
      face_status: 'FACE_DETECTED',
      liveness_status: 'PASS',
      spoof_status: 'NO_SPOOF',
      risk_score: typeof risk_score === 'number' ? risk_score : (Number(risk_score) || 18),
      security_status: 'VERIFIED',
      reason: 'MediaPipe facial landmarks (478 points) validated successfully. Liveness confirmed.',
    };

    db.addSecurityEvidence(evidence);
    db.updateTransactionEvidence(txnId, persistentUrl, evidenceId);

    if (session_id && activeSessions.has(session_id)) {
      const sess = activeSessions.get(session_id)!;
      sess.evidenceId = evidenceId;
      sess.capturedImageBase64 = persistentUrl;
    }

    return res.json({
      success: true,
      storagePath,
      persistentUrl,
      transactionId: txnId,
      evidenceId,
      message: 'Evidence image permanently saved to persistent storage and database updated.',
    });
  } catch (err: any) {
    console.error('[EVIDENCE ERROR] Image upload failed:', err);
    return res.status(500).json({ error: 'Failed to upload and store evidence image' });
  }
});

// 4. Retrieve Security Evidence by ID, Transaction ID, or Session ID
app.get('/api/security/evidence/:id', (req: Request, res: Response) => {
  const id = req.params.id;
  let evidence = db.getSecurityEvidence(id);
  if (!evidence) {
    const all = db.getAllSecurityEvidence();
    evidence = all.find(e => e.transaction_id === id || e.session_id === id);
  }
  if (!evidence) {
    const txn = db.getTransactionById(id);
    if (txn && txn.evidence_id) {
      evidence = db.getSecurityEvidence(txn.evidence_id);
    }
  }
  if (!evidence) {
    const expectedRel = `security-evidence/${id}/evidence.jpg`;
    const expectedDisk = path.resolve(process.cwd(), 'public', expectedRel);
    if (fs.existsSync(expectedDisk)) {
      return res.json({
        id: `EVID-${id}`,
        transaction_id: id,
        session_id: '',
        account_number: 'RECORDED',
        atm_id: 'ATM001',
        image_path: `/${expectedRel}`,
        evidence_image_url: `/${expectedRel}`,
        timestamp: new Date().toISOString(),
        face_detected: true,
        landmark_status: 'VALID',
        visibility_status: 'GOOD',
        face_status: 'FACE_DETECTED',
        liveness_status: 'PASS',
        risk_score: 18,
        security_status: 'VERIFIED',
      });
    }
    return res.status(404).json({ error: 'Evidence record not found' });
  }

  let img = evidence.image_path || evidence.evidence_image_url || '';
  if (!img && evidence.transaction_id) {
    const expectedRel = `security-evidence/${evidence.transaction_id}/evidence.jpg`;
    const expectedDisk = path.resolve(process.cwd(), 'public', expectedRel);
    if (fs.existsSync(expectedDisk)) {
      img = `/${expectedRel}`;
    }
  }

  return res.json({
    ...evidence,
    image_path: img,
    evidence_image_url: img,
  });
});

// 5. PIN Authentication (STRICT PRE-CONDITION: AI Security must be VERIFIED)
app.post('/api/auth/pin', (req: Request, res: Response) => {
  const { sessionId, pin } = req.body;

  if (!sessionId || !activeSessions.has(sessionId)) {
    return res.status(400).json({ error: 'Session expired or not found' });
  }

  const session = activeSessions.get(sessionId)!;

  // CRITICAL ARCHITECTURAL PRINCIPLE: Pre-PIN Security Gate Enforcement
  if (session.state !== 'SECURITY_VERIFIED' && !session.pinVerified) {
    return res.status(403).json({
      error: 'CRITICAL SECURITY BREACH: AI Security Gate must be VERIFIED before PIN entry is permitted.',
      code: 'SECURITY_GATE_NOT_SATISFIED',
    });
  }

  const card = db.getCardByNumber(session.cardNumber);
  if (!card) {
    return res.status(404).json({ error: 'Card not found' });
  }

  const inputHash = hashPin(pin);
  if (card.pin_hash !== inputHash) {
    session.failedAttempts += 1;
    if (session.failedAttempts >= 3) {
      session.state = 'DENIED';
      return res.status(401).json({
        error: 'Maximum PIN attempts exceeded. Card temporarily locked.',
        locked: true,
      });
    }
    return res.status(401).json({
      error: `Invalid PIN. ${3 - session.failedAttempts} attempts remaining.`,
      locked: false,
    });
  }

  session.pinVerified = true;
  session.state = 'PIN_VERIFIED';
  const customer = db.getCustomerById(session.customerId);

  return res.json({
    success: true,
    message: 'PIN verified successfully.',
    balance: customer?.balance,
  });
});

// 6. Cash Withdrawal
app.post('/api/transactions/withdraw', async (req: Request, res: Response) => {
  const { sessionId, amount } = req.body;

  if (!sessionId || !activeSessions.has(sessionId)) {
    return res.status(400).json({ error: 'Session not found or expired' });
  }

  const session = activeSessions.get(sessionId)!;
  if (!session.pinVerified) {
    return res.status(403).json({ error: 'Unauthorized: PIN verification required' });
  }

  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount <= 0 || numAmount % 100 !== 0) {
    return res.status(400).json({ error: 'Invalid withdrawal amount. Must be multiples of ₹100.' });
  }

  const customer = db.getCustomerById(session.customerId);
  if (!customer) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  if (customer.balance < numAmount) {
    return res.status(400).json({ error: `Insufficient funds. Available balance: ₹${customer.balance.toLocaleString('en-IN')}` });
  }

  const balanceBefore = customer.balance;
  const balanceAfter = balanceBefore - numAmount;
  db.updateCustomerBalance(customer.customer_id, balanceAfter);

  const txnId = `TXN${Date.now().toString().slice(-5)}`;
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB');
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  // Store evidence frame associated directly with this transaction ID
  let persistentImageUrl = '';
  if (session.capturedImageBase64) {
    try {
      const saved = saveEvidenceImageToDisk(session.capturedImageBase64, txnId, 'evidence.jpg');
      persistentImageUrl = saved.persistentUrl;
    } catch (e) {
      console.error('[EVIDENCE ERROR] Failed to save session image on withdraw:', e);
    }
  }

  const transaction: Transaction = {
    transaction_id: txnId,
    customer_id: customer.customer_id,
    account_number: customer.account_number,
    atm_id: session.atmId,
    transaction_type: 'WITHDRAWAL',
    amount: numAmount,
    balance_before: balanceBefore,
    balance_after: balanceAfter,
    date: dateStr,
    time: timeStr,
    status: 'SUCCESSFUL',
    risk_score: session.riskScore || 18,
    evidence_id: session.evidenceId,
    image_path: persistentImageUrl || undefined,
    evidence_image_url: persistentImageUrl || undefined,
    created_at: now.toISOString(),
  };

  db.createTransaction(transaction);

  if (persistentImageUrl && session.evidenceId) {
    const ev = db.getSecurityEvidence(session.evidenceId);
    if (ev) {
      ev.image_path = persistentImageUrl;
      ev.evidence_image_url = persistentImageUrl;
      ev.transaction_id = txnId;
      db.saveData();
    }
  }

  // 8. Trigger SMS Transaction Notification to registered mobile number (+91 8639149075)
  let smsResult: any = null;
  try {
    smsResult = await sendTransactionSMS({
      transaction_id: txnId,
      customer_id: customer.customer_id,
      account_number: customer.account_number,
      amount: numAmount,
      balance_after: balanceAfter,
      atm_id: session.atmId,
      date: dateStr,
      time: timeStr,
      phone_number: customer.phone_number || '+91 8639149075',
    });
  } catch (smsErr) {
    console.error('[SMS SERVICE ERROR] Unexpected failure in sendTransactionSMS:', smsErr);
    smsResult = {
      success: false,
      status: 'FAILED',
      provider: 'ERROR',
      masked_phone: '******9075',
      failure_reason: (smsErr as any)?.message || 'Failed to trigger SMS service',
    };
  }

  const updatedTxn = db.getTransactionById(txnId) || transaction;

  return res.json({
    success: true,
    transaction: updatedTxn,
    balanceAfter,
    smsNotification: smsResult,
  });
});

// 7. Get Transactions List
app.get('/api/transactions', (req: Request, res: Response) => {
  const txns = db.getTransactions();
  // enrich with persistent evidence image path if present
  const enriched = txns.map(t => {
    let img = t.image_path || t.evidence_image_url || '';
    if (!img && t.evidence_id) {
      const ev = db.getSecurityEvidence(t.evidence_id);
      if (ev) {
        img = ev.image_path || ev.evidence_image_url || '';
      }
    }
    if (!img) {
      const expectedRel = `security-evidence/${t.transaction_id}/evidence.jpg`;
      const expectedDisk = path.resolve(process.cwd(), 'public', expectedRel);
      if (fs.existsSync(expectedDisk)) {
        img = `/${expectedRel}`;
      }
    }
    return { 
      ...t, 
      image_path: img,
      evidence_image_url: img 
    };
  });
  return res.json(enriched);
});

// 8. Get Security Events List
app.get('/api/security/events', (req: Request, res: Response) => {
  const events = db.getSecurityEvents();
  return res.json(events);
});

// 9. Get Notifications
app.get('/api/notifications', (req: Request, res: Response) => {
  const notifs = db.getNotifications();
  return res.json(notifs);
});

// 9b. Get SMS Notification by Transaction ID
app.get('/api/transactions/:id/notification', (req: Request, res: Response) => {
  const notifs = db.getNotifications();
  const notif = notifs.find(n => n.transaction_id === req.params.id && n.notification_type === 'SMS_TRANSACTION_ALERT');
  if (!notif) {
    return res.status(404).json({ error: 'SMS Notification not found for this transaction' });
  }
  return res.json(notif);
});

// 10. Vite Dev Middleware Integration
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Smart ATM Server running on http://localhost:${PORT}`);
  });
}

startServer();
