import fs from 'fs';
import path from 'path';
import { 
  Customer, 
  Card, 
  ATM, 
  Transaction, 
  SecurityEvent, 
  SecurityEvidence, 
  CustomerNotification 
} from '../src/types/database.js';

export type { 
  Customer, 
  Card, 
  ATM, 
  Transaction, 
  SecurityEvent, 
  SecurityEvidence, 
  CustomerNotification 
};

// Deterministic PIN hash (never plaintext)
export function hashPin(pin: string): string {
  let hash = 0;
  for (let i = 0; i < pin.length; i++) {
    const char = pin.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return `hash_sec_${Math.abs(hash).toString(16).padStart(8, '0')}`;
}

const DB_STORE_PATH = path.resolve(process.cwd(), 'data', 'bank_records.json');

export class BankDatabase {
  private customers: Map<string, Customer> = new Map();
  private cards: Map<string, Card> = new Map();
  private atms: Map<string, ATM> = new Map();
  private transactions: Transaction[] = [];
  private securityEvents: SecurityEvent[] = [];
  private securityEvidenceMap: Map<string, SecurityEvidence> = new Map();
  private notifications: CustomerNotification[] = [];

  constructor() {
    this.initDatabase();
  }

  private initDatabase(): void {
    try {
      if (fs.existsSync(DB_STORE_PATH)) {
        const raw = fs.readFileSync(DB_STORE_PATH, 'utf-8');
        const data = JSON.parse(raw);
        if (data.customers) {
          data.customers.forEach((c: Customer) => {
            if (c.customer_id === 'CUST-882194' || c.account_number === '109283746512') {
              c.phone_number = '+91 8639149075';
              c.email = 'ashokkumarvelpula025@gmail.com';
            }
            this.customers.set(c.customer_id, c);
          });
        }
        if (data.cards) {
          data.cards.forEach((card: Card) => this.cards.set(card.card_number, card));
        }
        if (data.atms) {
          data.atms.forEach((atm: ATM) => this.atms.set(atm.atm_id, atm));
        }
        this.transactions = data.transactions || [];
        this.securityEvents = data.securityEvents || [];
        if (data.securityEvidence) {
          data.securityEvidence.forEach((ev: SecurityEvidence) => {
            this.securityEvidenceMap.set(ev.id, ev);
            if (ev.session_id) this.securityEvidenceMap.set(ev.session_id, ev);
            if (ev.transaction_id) this.securityEvidenceMap.set(ev.transaction_id, ev);
          });
        }
        this.notifications = data.notifications || [];
        return;
      }
    } catch (err) {
      console.warn('Failed to load persisted database, re-seeding:', err);
    }

    this.seedInitialData();
    this.saveData();
  }

  public saveData(): void {
    try {
      const dir = path.dirname(DB_STORE_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const uniqueEvidence = Array.from(new Map(
        Array.from(this.securityEvidenceMap.values()).map(ev => [ev.id, ev])
      ).values());

      const data = {
        customers: Array.from(this.customers.values()),
        cards: Array.from(this.cards.values()),
        atms: Array.from(this.atms.values()),
        transactions: this.transactions,
        securityEvents: this.securityEvents,
        securityEvidence: uniqueEvidence,
        notifications: this.notifications,
      };

      fs.writeFileSync(DB_STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to persist database to disk:', err);
    }
  }

  public seedInitialData(): void {
    this.customers.clear();
    this.cards.clear();
    this.atms.clear();
    this.transactions = [];
    this.securityEvents = [];
    this.securityEvidenceMap.clear();
    this.notifications = [];

    // Default Demo Customer: Aditya Sharma
    const customer1: Customer = {
      customer_id: 'CUST-882194',
      account_number: '109283746512',
      name: 'Aditya Sharma',
      phone_number: '+91 8639149075',
      email: 'ashokkumarvelpula025@gmail.com',
      account_status: 'ACTIVE',
      balance: 45000,
      created_at: new Date(Date.now() - 365 * 86400000).toISOString(),
    };
    this.customers.set(customer1.customer_id, customer1);

    // Default Demo Card - PIN is 4829
    const card1: Card = {
      card_id: 'CARD-99120',
      customer_id: customer1.customer_id,
      card_reference: '**** **** **** 4829',
      card_number: '4532789123454829',
      pin_hash: hashPin('4829'),
      status: 'ACTIVE',
      created_at: new Date(Date.now() - 300 * 86400000).toISOString(),
    };
    this.cards.set(card1.card_number, card1);

    // Second Demo Customer: Priya Narayanan
    const customer2: Customer = {
      customer_id: 'CUST-339102',
      account_number: '984521039485',
      name: 'Priya Narayanan',
      phone_number: '+91 91234 56789',
      email: 'priya.n@apexbank.in',
      account_status: 'ACTIVE',
      balance: 82500,
      created_at: new Date(Date.now() - 200 * 86400000).toISOString(),
    };
    this.customers.set(customer2.customer_id, customer2);

    // Second Demo Card - PIN is 1234
    const card2: Card = {
      card_id: 'CARD-44109',
      customer_id: customer2.customer_id,
      card_reference: '**** **** **** 1234',
      card_number: '5424981276341234',
      pin_hash: hashPin('1234'),
      status: 'ACTIVE',
      created_at: new Date(Date.now() - 180 * 86400000).toISOString(),
    };
    this.cards.set(card2.card_number, card2);

    // ATM Terminal
    const atm: ATM = {
      atm_id: 'ATM001',
      location: 'Central Plaza Branch, Level 1',
      status: 'ONLINE',
      cash_available: 500000,
      created_at: new Date(Date.now() - 700 * 86400000).toISOString(),
    };
    this.atms.set(atm.atm_id, atm);

    // Initial past transactions with evidence reference
    const prevTime = new Date(Date.now() - 3600000);
    const prevTxnId = 'TXN00125';
    const prevEvId = 'EVID-20260922-001';

    const evidence1: SecurityEvidence = {
      id: prevEvId,
      transaction_id: prevTxnId,
      session_id: 'SESS-PREV-001',
      customer_id: customer1.customer_id,
      account_number: customer1.account_number,
      atm_id: atm.atm_id,
      image_path: '',
      timestamp: prevTime.toISOString(),
      face_detected: true,
      face_status: 'FACE_DETECTED',
      liveness_status: 'PASS',
      spoof_status: 'NO_SPOOF',
      risk_score: 18,
      security_status: 'VERIFIED',
      reason: 'OpenCV Haar cascade face detected, single subject, liveness verified.',
    };
    this.securityEvidenceMap.set(prevEvId, evidence1);

    this.transactions.push({
      transaction_id: prevTxnId,
      customer_id: customer1.customer_id,
      account_number: customer1.account_number,
      atm_id: atm.atm_id,
      transaction_type: 'WITHDRAWAL',
      amount: 5000,
      balance_before: 50000,
      balance_after: 45000,
      date: prevTime.toLocaleDateString('en-GB'),
      time: prevTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      status: 'SUCCESSFUL',
      risk_score: 18,
      evidence_id: prevEvId,
    });

    this.securityEvents.push({
      event_id: 'SEC-20260922-801',
      transaction_id: prevTxnId,
      customer_id: customer1.customer_id,
      account_number: customer1.account_number,
      atm_id: atm.atm_id,
      event_type: 'SECURITY_VERIFICATION_PASSED',
      face_status: 'PASS',
      liveness_status: 'PASS',
      spoof_status: 'NO_SPOOF',
      security_status: 'VERIFIED',
      risk_level: 'LOW',
      risk_score: 18,
      reason: 'OpenCV face detected and verified. Risk score: 18%. PIN entry unlocked.',
      timestamp: prevTime.toISOString(),
    });
  }

  // Customer queries
  public getCustomerById(id: string): Customer | undefined {
    return this.customers.get(id);
  }

  public getCustomerByAccount(accountNumber: string): Customer | undefined {
    const trimmed = accountNumber.trim();
    for (const cust of this.customers.values()) {
      if (cust.account_number === trimmed || cust.account_number.endsWith(trimmed)) {
        return cust;
      }
    }
    return undefined;
  }

  // Card queries
  public getCardByNumber(cardNumber: string): Card | undefined {
    const clean = cardNumber.replace(/\s+/g, '');
    if (this.cards.has(clean)) {
      return this.cards.get(clean);
    }
    for (const card of this.cards.values()) {
      if (card.card_number.endsWith(clean) || card.card_reference.includes(clean)) {
        return card;
      }
    }
    return undefined;
  }

  public getAllCards(): Card[] {
    return Array.from(this.cards.values());
  }

  public getAllCustomers(): Customer[] {
    return Array.from(this.customers.values());
  }

  // ATM queries
  public getATM(atmId: string): ATM | undefined {
    return this.atms.get(atmId);
  }

  // Transaction operations
  public createTransaction(txn: Transaction): void {
    this.transactions.unshift(txn);
    this.saveData();
  }

  public getTransactionById(transactionId: string): Transaction | undefined {
    return this.transactions.find(t => t.transaction_id === transactionId);
  }

  public updateTransactionEvidence(transactionId: string, imagePath: string, evidenceId?: string): boolean {
    const txn = this.transactions.find(t => t.transaction_id === transactionId);
    if (!txn) return false;
    txn.image_path = imagePath;
    txn.evidence_image_url = imagePath;
    if (evidenceId) {
      txn.evidence_id = evidenceId;
    }
    // Also update any matching evidence record
    if (txn.evidence_id && this.securityEvidenceMap.has(txn.evidence_id)) {
      const ev = this.securityEvidenceMap.get(txn.evidence_id)!;
      ev.image_path = imagePath;
      ev.evidence_image_url = imagePath;
      ev.transaction_id = transactionId;
    }
    this.saveData();
    return true;
  }

  public updateTransactionSMS(
    transactionId: string,
    smsDetails: {
      sms_status: 'SENT' | 'SIMULATED' | 'FAILED';
      sms_phone_masked?: string;
      sms_sent_at?: string;
      sms_failure_reason?: string;
      sms_provider?: string;
      sms_message?: string;
    }
  ): boolean {
    const txn = this.transactions.find(t => t.transaction_id === transactionId);
    if (!txn) return false;
    Object.assign(txn, smsDetails);
    this.saveData();
    return true;
  }

  public getTransactions(): Transaction[] {
    return [...this.transactions];
  }

  public updateCustomerBalance(customerId: string, newBalance: number): boolean {
    const cust = this.customers.get(customerId);
    if (!cust) return false;
    cust.balance = newBalance;
    this.saveData();
    return true;
  }

  // Security Evidence operations
  public addSecurityEvidence(evidence: SecurityEvidence): void {
    this.securityEvidenceMap.set(evidence.id, evidence);
    if (evidence.session_id) {
      this.securityEvidenceMap.set(evidence.session_id, evidence);
    }
    if (evidence.transaction_id) {
      this.securityEvidenceMap.set(evidence.transaction_id, evidence);
    }
    this.saveData();
  }

  public getSecurityEvidence(idOrSessionId: string): SecurityEvidence | undefined {
    return this.securityEvidenceMap.get(idOrSessionId);
  }

  public getAllSecurityEvidence(): SecurityEvidence[] {
    const unique = new Map<string, SecurityEvidence>();
    for (const item of this.securityEvidenceMap.values()) {
      unique.set(item.id, item);
    }
    return Array.from(unique.values());
  }

  // Security Events
  public addSecurityEvent(event: SecurityEvent): void {
    this.securityEvents.unshift(event);
    this.saveData();
  }

  public getSecurityEvents(): SecurityEvent[] {
    return [...this.securityEvents];
  }

  // Notifications
  public addNotification(notif: CustomerNotification): void {
    this.notifications.unshift(notif);
    this.saveData();
  }

  public getNotifications(customerId?: string): CustomerNotification[] {
    if (customerId) {
      return this.notifications.filter(n => n.customer_id === customerId);
    }
    return [...this.notifications];
  }
}

export const db = new BankDatabase();
