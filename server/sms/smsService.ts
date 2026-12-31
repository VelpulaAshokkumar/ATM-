import { db } from '../database.js';
import { CustomerNotification, Transaction } from '../../src/types/database.js';

export interface SendTransactionSMSParams {
  transaction_id: string;
  customer_id: string;
  account_number: string;
  amount: number;
  balance_after: number;
  atm_id: string;
  date: string;
  time: string;
  phone_number?: string;
}

export interface SendSMSResult {
  success: boolean;
  status: 'SENT' | 'SIMULATED' | 'FAILED';
  provider: string;
  provider_message_id?: string;
  masked_phone: string;
  message: string;
  failure_reason?: string;
  sent_at?: string;
  is_duplicate?: boolean;
}

// In-memory idempotency cache (transaction_id + notification_type)
const processedSMSKeys = new Set<string>();

/**
 * Helper to mask phone number: e.g. +91 8639149075 -> ******9075
 */
export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const lastFour = digits.length >= 4 ? digits.slice(-4) : digits;
  return `******${lastFour}`;
}

/**
 * Helper to mask account number: e.g. 109283746512 -> XXXX6512
 */
export function maskAccountNumber(acc: string): string {
  const clean = acc.trim();
  const lastFour = clean.length >= 4 ? clean.slice(-4) : clean;
  return `XXXX${lastFour}`;
}

/**
 * Format banking-style SMS transaction alert
 */
export function buildTransactionSMSContent(params: {
  account_number: string;
  amount: number;
  atm_id: string;
  transaction_id: string;
  balance_after: number;
  date: string;
  time: string;
}): string {
  const maskedAcc = maskAccountNumber(params.account_number);
  const formattedAmount = params.amount.toLocaleString('en-IN');
  const formattedBalance = params.balance_after.toLocaleString('en-IN');

  return (
    `Your account ${maskedAcc} has been debited by Rs. ${formattedAmount}.\n\n` +
    `ATM: ${params.atm_id}\n` +
    `Transaction ID: ${params.transaction_id}\n` +
    `Available Balance: Rs. ${formattedBalance}\n` +
    `Date/Time: ${params.date} ${params.time}\n\n` +
    `If you did not perform this transaction, please contact your bank immediately.`
  );
}

/**
 * Dispatches real SMS using configured provider or falls back to safe SIMULATED mode.
 * Real SMS credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, etc.) are kept server-side only.
 */
export async function sendTransactionSMS(
  params: SendTransactionSMSParams
): Promise<SendSMSResult> {
  const {
    transaction_id,
    customer_id,
    account_number,
    amount,
    balance_after,
    atm_id,
    date,
    time,
  } = params;

  // 1. Idempotency Check: Prevent duplicate SMS per transaction ID + notification type
  const idempotencyKey = `${transaction_id}:SMS_TRANSACTION_ALERT`;
  if (processedSMSKeys.has(idempotencyKey)) {
    console.log(`[SMS SERVICE] Idempotency hit: SMS already processed for ${idempotencyKey}`);
    const existingNotif = db.getNotifications().find(
      n => n.transaction_id === transaction_id && n.notification_type === 'SMS_TRANSACTION_ALERT'
    );
    const maskedPhone = maskPhoneNumber(params.phone_number || '+91 8639149075');
    return {
      success: existingNotif ? existingNotif.status !== 'FAILED' : true,
      status: (existingNotif?.status as any) || 'SENT',
      provider: existingNotif?.provider || 'IDEMPOTENT_CACHE',
      provider_message_id: existingNotif?.provider_message_id,
      masked_phone: maskedPhone,
      message: existingNotif?.message || '',
      sent_at: existingNotif?.sent_at,
      failure_reason: existingNotif?.failure_reason,
      is_duplicate: true,
    };
  }

  // Mark as processed in idempotency set
  processedSMSKeys.add(idempotencyKey);

  // 2. Resolve destination phone number
  // Primary demo recipient requested by customer: +91 8639149075
  let destinationPhone = (params.phone_number || '').trim();
  if (!destinationPhone && customer_id) {
    const cust = db.getCustomerById(customer_id);
    if (cust && cust.phone_number) {
      destinationPhone = cust.phone_number.trim();
    }
  }
  if (!destinationPhone) {
    destinationPhone = '+91 8639149075';
  }

  const maskedPhone = maskPhoneNumber(destinationPhone);
  const smsBody = buildTransactionSMSContent({
    account_number,
    amount,
    atm_id,
    transaction_id,
    balance_after,
    date,
    time,
  });

  console.log(`[SMS SERVICE] Initiating transaction SMS alert for ${transaction_id} to ${maskedPhone}...`);

  // Provider configuration detection (server-side only)
  const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID || process.env.SMS_ACCOUNT_ID;
  const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN || process.env.SMS_AUTH_TOKEN;
  const twilioFromNumber = process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM_NUMBER || process.env.SMS_FROM_NUMBER;

  // Format destination and from numbers
  let formattedDestination = destinationPhone.replace(/\s+/g, '');
  if (!formattedDestination.startsWith('+')) {
    if (formattedDestination.length === 10) formattedDestination = `+91${formattedDestination}`;
    else formattedDestination = `+${formattedDestination}`;
  }

  let formattedFromNumber = (twilioFromNumber || '').trim().replace(/\s+/g, '');
  if (formattedFromNumber && !formattedFromNumber.startsWith('+') && !formattedFromNumber.startsWith('MG')) {
    if (formattedFromNumber.length === 10) formattedFromNumber = `+91${formattedFromNumber}`;
    else formattedFromNumber = `+${formattedFromNumber}`;
  }

  let sendResult: {
    status: 'SENT' | 'SIMULATED' | 'FAILED';
    provider: string;
    provider_message_id?: string;
    failure_reason?: string;
  };

  try {
    if (twilioAccountSid && twilioAuthToken && formattedFromNumber) {
      // Real Twilio SMS Delivery
      console.log(`[SMS SERVICE] Dispatching real SMS via Twilio from ${formattedFromNumber} to ${formattedDestination}...`);
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`;
      const authHeader = 'Basic ' + Buffer.from(`${twilioAccountSid}:${twilioAuthToken}`).toString('base64');

      const formData = new URLSearchParams();
      formData.append('To', formattedDestination);
      formData.append('From', formattedFromNumber);
      formData.append('Body', smsBody);

      const twilioRes = await fetch(twilioUrl, {
        method: 'POST',
        headers: {
          'Authorization': authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formData.toString(),
      });

      const twilioJson = await twilioRes.json().catch(() => ({}));

      if (twilioRes.ok) {
        console.log(`[SMS SERVICE] Twilio SMS successfully delivered! SID: ${twilioJson.sid}`);
        sendResult = {
          status: 'SENT',
          provider: 'TWILIO',
          provider_message_id: twilioJson.sid,
        };
      } else {
        let errorMsg = twilioJson.message || twilioJson.error_message || `HTTP ${twilioRes.status} Error`;
        if (twilioJson.code === 20003 || errorMsg.includes('invalid username')) {
          errorMsg = `Twilio Auth Error (20003): Invalid Account SID or Auth Token.`;
        } else if (twilioJson.code === 572003 || errorMsg.includes("isn't assigned to this verified messaging recipient")) {
          errorMsg = `Twilio Trial Error (572003): 'From' number must be your Twilio-assigned trial number (click 'Get phone number' in your Twilio Console), not your personal mobile number.`;
        } else if (twilioJson.code === 572006 || errorMsg.includes('Invalid template name')) {
          errorMsg = `Twilio India Restriction (572006): Twilio trial accounts cannot send custom SMS to Indian (+91) numbers without an upgraded account or predefined template.`;
        } else if (twilioJson.code === 21606 || twilioJson.code === 21211) {
          errorMsg = `Twilio Phone Number Error: ${errorMsg}. Make sure 'From' is an active Twilio number in your account.`;
        }
        console.error(`[SMS SERVICE ERROR] Twilio send failed: ${errorMsg}`);
        sendResult = {
          status: 'FAILED',
          provider: 'TWILIO',
          failure_reason: errorMsg,
        };
      }
    } else {
      // Safe Test Mode (Simulation): No real credentials provided
      console.log(`[SMS SERVICE] No real SMS provider credentials configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN).`);
      console.log(`[SMS SERVICE] Executing in safe test mode (SIMULATED) for ${destinationPhone}:`);
      console.log(`----------------------------------------`);
      console.log(smsBody);
      console.log(`----------------------------------------`);

      sendResult = {
        status: 'SIMULATED',
        provider: 'SIMULATOR',
        provider_message_id: `SIM-MSG-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        failure_reason: undefined,
      };
    }
  } catch (err: any) {
    console.error(`[SMS SERVICE ERROR] Exception occurred during SMS delivery:`, err);
    sendResult = {
      status: 'FAILED',
      provider: twilioAccountSid ? 'TWILIO' : 'UNKNOWN',
      failure_reason: err?.message || 'Unexpected SMS provider exception',
    };
  }

  // 3. Store notification record in Bank Database
  const notificationId = `NOTIF-SMS-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
  const nowIso = new Date().toISOString();

  const notifRecord: CustomerNotification = {
    notification_id: notificationId,
    customer_id,
    transaction_id,
    phone_number: destinationPhone,
    notification_type: 'SMS_TRANSACTION_ALERT',
    title: 'ATM Cash Withdrawal SMS Alert',
    message: smsBody,
    provider: sendResult.provider,
    status: sendResult.status,
    provider_message_id: sendResult.provider_message_id,
    sent_at: sendResult.status === 'SENT' ? nowIso : undefined,
    failure_reason: sendResult.failure_reason,
    created_at: nowIso,
  };

  db.addNotification(notifRecord);

  // 4. Update transaction record with SMS status for admin history
  db.updateTransactionSMS(transaction_id, {
    sms_status: sendResult.status,
    sms_phone_masked: maskedPhone,
    sms_sent_at: sendResult.status === 'SENT' ? nowIso : undefined,
    sms_failure_reason: sendResult.failure_reason,
    sms_provider: sendResult.provider,
    sms_message: smsBody,
  });

  return {
    success: sendResult.status !== 'FAILED',
    status: sendResult.status,
    provider: sendResult.provider,
    provider_message_id: sendResult.provider_message_id,
    masked_phone: maskedPhone,
    message: smsBody,
    sent_at: sendResult.status === 'SENT' ? nowIso : undefined,
    failure_reason: sendResult.failure_reason,
  };
}
