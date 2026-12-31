export interface Customer {
  customer_id: string;
  account_number: string;
  name: string;
  phone_number: string;
  email: string;
  account_status: 'ACTIVE' | 'BLOCKED' | 'FLAGGED';
  balance: number;
  created_at: string;
}

export interface Card {
  card_id: string;
  customer_id: string;
  card_reference: string;
  card_number: string;
  pin_hash: string;
  status: 'ACTIVE' | 'BLOCKED' | 'EXPIRED';
  created_at: string;
}

export interface ATM {
  atm_id: string;
  location: string;
  status: 'ONLINE' | 'MAINTENANCE' | 'OFFLINE';
  cash_available: number;
  created_at: string;
}

export interface Transaction {
  transaction_id: string;
  customer_id: string;
  account_number: string;
  atm_id: string;
  transaction_type: 'WITHDRAWAL' | 'BALANCE_INQUIRY' | 'MINI_STATEMENT' | 'TRANSFER';
  amount: number;
  balance_before: number;
  balance_after: number;
  date: string;
  time: string;
  status: 'SUCCESSFUL' | 'FAILED' | 'BLOCKED';
  failure_reason?: string;
  security_event_id?: string;
  evidence_id?: string;
  risk_score?: number;
  image_path?: string;
  evidence_image_url?: string;
  created_at?: string;
  sms_status?: 'SENT' | 'SIMULATED' | 'FAILED';
  sms_phone_masked?: string;
  sms_sent_at?: string;
  sms_failure_reason?: string;
  sms_provider?: string;
  sms_message?: string;
}

export interface SecurityEvidence {
  id: string;
  transaction_id?: string;
  session_id: string;
  customer_id?: string;
  account_number: string;
  atm_id: string;
  image_path: string; // Stored securely
  evidence_image_url?: string;
  timestamp: string;
  created_at?: string;
  face_detected: boolean;
  landmark_status?: string;
  visibility_status?: string;
  face_status: string;
  liveness_status: string;
  spoof_status?: string;
  risk_score: number; // Deterministic numerical risk e.g. 18
  security_status: 'VERIFIED' | 'RETRY' | 'DENIED';
  reason?: string;
}

export interface SecurityEvent {
  event_id: string;
  transaction_id?: string;
  customer_id?: string;
  account_number?: string;
  atm_id: string;
  event_type: 
    | 'FACE_NOT_DETECTED'
    | 'FACE_NOT_VISIBLE'
    | 'MULTIPLE_FACES'
    | 'LIVENESS_FAILED'
    | 'SPOOF_DETECTED'
    | 'CAMERA_BLOCKED'
    | 'IMAGE_QUALITY_FAILED'
    | 'SECURITY_VERIFICATION_PASSED'
    | 'SECURITY_VERIFICATION_FAILED'
    | 'TRANSACTION_BLOCKED';
  face_status: 'PASS' | 'FAIL' | 'MULTIPLE' | 'NONE';
  liveness_status: 'PASS' | 'FAIL' | 'SUSPICIOUS' | 'NOT_TESTED';
  spoof_status: 'NO_SPOOF' | 'SPOOF' | 'UNCERTAIN';
  security_status: 'VERIFIED' | 'RETRY' | 'DENIED';
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH';
  risk_score?: number;
  reason: string;
  evidence_image_path?: string;
  timestamp: string;
}

export interface CustomerNotification {
  notification_id: string;
  customer_id: string;
  transaction_id?: string;
  phone_number?: string;
  notification_type: 'SMS_TRANSACTION_ALERT' | 'TRANSACTION_ALERT' | 'SECURITY_ALERT' | 'LOGIN_NOTICE';
  title?: string;
  message: string;
  provider?: string;
  status: 'PENDING' | 'SENT' | 'SIMULATED' | 'FAILED' | 'DELIVERED' | 'READ';
  provider_message_id?: string;
  sent_at?: string;
  failure_reason?: string;
  created_at: string;
}
