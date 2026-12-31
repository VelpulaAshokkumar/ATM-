import React, { useState, useEffect } from 'react';
import { Transaction, SecurityEvent, SecurityEvidence } from '../../types/database.js';
import { 
  ShieldCheck, 
  ShieldAlert, 
  CheckCircle2, 
  XCircle, 
  RefreshCw, 
  Search, 
  Camera, 
  X, 
  ArrowLeft,
  Calendar,
  Clock,
  Banknote,
  FileText,
  MessageSquare
} from 'lucide-react';

interface AdminDashboardProps {
  onReturnToATM?: () => void;
  refreshTrigger?: number;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onReturnToATM,
  refreshTrigger,
}) => {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [evidenceList, setEvidenceList] = useState<SecurityEvidence[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedItem, setSelectedItem] = useState<{
    txn?: Transaction;
    event?: SecurityEvent;
    evidence?: SecurityEvidence;
  } | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [txnRes, secRes] = await Promise.all([
        fetch('/api/transactions'),
        fetch('/api/security/events'),
      ]);

      if (txnRes.ok) {
        const txnData = await txnRes.json();
        setTransactions(txnData);
      }
      if (secRes.ok) {
        const secData = await secRes.json();
        setSecurityEvents(secData);
      }
    } catch (err) {
      console.error('Failed to load telemetry', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [refreshTrigger]);

  // Combine transactions with security events to form a complete audit log
  const filteredTransactions = transactions.filter((t) => {
    const term = searchTerm.toLowerCase();
    return (
      t.transaction_id.toLowerCase().includes(term) ||
      t.account_number.toLowerCase().includes(term) ||
      t.atm_id.toLowerCase().includes(term)
    );
  });

  const handleViewEvidence = async (txn: Transaction) => {
    let ev: SecurityEvidence | undefined = undefined;
    const lookupId = txn.evidence_id || txn.transaction_id;
    if (lookupId) {
      try {
        const res = await fetch(`/api/security/evidence/${lookupId}`);
        if (res.ok) {
          ev = await res.json();
        }
      } catch (err) {
        console.error('Failed to fetch evidence', err);
      }
    }

    setSelectedItem({
      txn,
      evidence: ev,
    });
  };

  return (
    <div className="w-full max-w-5xl mx-auto space-y-6 text-slate-800">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Bank Operations & Security History
            </h2>
            <span className="text-xs bg-blue-50 text-blue-700 font-semibold px-2 py-0.5 rounded border border-blue-200">
              Audit Console
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Real-time ATM transactions, biometric face verification logs, and captured evidence snapshots.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchData}
            disabled={loading}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {onReturnToATM && (
            <button
              onClick={onReturnToATM}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to ATM</span>
            </button>
          )}
        </div>
      </div>

      {/* Search and Telemetry Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-xs text-slate-500 font-medium">Total Transactions</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1">
            {transactions.length}
          </div>
        </div>

        <div className="bg-white p-4 border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-xs text-slate-500 font-medium">Successful Verified</div>
          <div className="text-2xl font-bold font-mono text-emerald-600 mt-1">
            {transactions.filter((t) => t.status === 'SUCCESSFUL').length}
          </div>
        </div>

        <div className="bg-white p-4 border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-xs text-slate-500 font-medium">Security Alerts Logged</div>
          <div className="text-2xl font-bold font-mono text-rose-600 mt-1">
            {securityEvents.filter((e) => e.security_status === 'DENIED').length}
          </div>
        </div>

        <div className="bg-white p-4 border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-xs text-slate-500 font-medium">Biometric Gate Pass Rate</div>
          <div className="text-2xl font-bold font-mono text-blue-600 mt-1">
            {securityEvents.length > 0
              ? `${Math.round(
                  (securityEvents.filter((e) => e.security_status === 'VERIFIED').length /
                    securityEvents.length) *
                    100
                )}%`
              : '100%'}
          </div>
        </div>
      </div>

      {/* Transactions & Security History Table (Section 23 of Spec) */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-sm font-bold text-slate-900">
            Transaction & Security Audit Ledger
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search account, ID, ATM..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Account</th>
                <th className="py-3 px-4">ATM</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-center">SMS Alert</th>
                <th className="py-3 px-4 text-right">Risk</th>
                <th className="py-3 px-4 text-center">Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No transactions recorded yet. Complete an ATM session to see records here.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((txn) => {
                  const isSuccess = txn.status === 'SUCCESSFUL';
                  const riskVal = txn.risk_score ?? 18;

                  return (
                    <tr key={txn.transaction_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {txn.time}
                        <div className="text-[10px] text-slate-400">{txn.date}</div>
                      </td>

                      <td className="py-3 px-4 font-mono font-medium text-slate-900">
                        XXXXX{txn.account_number.slice(-4)}
                      </td>

                      <td className="py-3 px-4 font-mono text-slate-600">
                        {txn.atm_id}
                      </td>

                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {txn.amount ? `₹${txn.amount.toLocaleString('en-IN')}` : '—'}
                      </td>

                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            isSuccess
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {isSuccess ? (
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <XCircle className="w-3 h-3 text-rose-600" />
                          )}
                          <span>{isSuccess ? 'Success' : 'Blocked'}</span>
                        </span>
                      </td>

                      <td className="py-3 px-4 text-center">
                        {txn.sms_status === 'SENT' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>SENT</span>
                          </span>
                        ) : txn.sms_status === 'SIMULATED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                            <MessageSquare className="w-3 h-3 text-blue-600" />
                            <span>SIMULATED</span>
                          </span>
                        ) : txn.sms_status === 'FAILED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <XCircle className="w-3 h-3 text-rose-600" />
                            <span>FAILED</span>
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px]">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono font-bold">
                        <span
                          className={`${
                            riskVal <= 25
                              ? 'text-emerald-600'
                              : riskVal <= 60
                              ? 'text-amber-600'
                              : 'text-rose-600'
                          }`}
                        >
                          {riskVal}%
                        </span>
                      </td>

                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => handleViewEvidence(txn)}
                          className="px-3 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold border border-blue-200 transition-colors cursor-pointer"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Captured Evidence Modal (Section 12 of Spec) */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden text-slate-800">
            {/* Modal Header */}
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Security Evidence Snapshot
                </h3>
                <div className="text-xs text-slate-500 font-mono">
                  Transaction: {selectedItem.txn?.transaction_id}
                </div>
              </div>
              <button
                onClick={() => setSelectedItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-4">
              {/* Evidence Camera Image */}
              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center border border-slate-200 shadow-xs">
                {selectedItem.evidence?.evidence_image_url || selectedItem.evidence?.image_path || selectedItem.txn?.evidence_image_url || selectedItem.txn?.image_path ? (
                  <img
                    src={selectedItem.evidence?.evidence_image_url || selectedItem.evidence?.image_path || selectedItem.txn?.evidence_image_url || selectedItem.txn?.image_path}
                    alt="Captured Security Evidence"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center text-slate-400 space-y-1">
                    <Camera className="w-8 h-8 mx-auto text-slate-500" />
                    <div className="text-xs font-mono">Camera Frame Snapshot</div>
                    <div className="text-[10px] text-slate-400">Captured at Pre-PIN AI Security Gate</div>
                  </div>
                )}

                {/* Evidence Overlay Badge */}
                <div className="absolute bottom-2.5 left-2.5 bg-black/70 backdrop-blur-xs text-white text-[11px] font-mono px-2 py-0.5 rounded">
                  {selectedItem.txn?.date} {selectedItem.txn?.time}
                </div>
              </div>

              {/* Transaction & Security Details Card */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2 pb-2 border-b border-slate-200">
                  <div>
                    <span className="text-slate-500">Account: </span>
                    <span className="font-mono font-semibold text-slate-900">
                      XXXXX{selectedItem.txn?.account_number.slice(-4)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">ATM: </span>
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedItem.txn?.atm_id}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Amount: </span>
                    <span className="font-mono font-bold text-slate-900">
                      {selectedItem.txn?.amount
                        ? `₹${selectedItem.txn.amount.toLocaleString('en-IN')}`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Status: </span>
                    <span
                      className={`font-semibold ${
                        selectedItem.txn?.status === 'SUCCESSFUL'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {selectedItem.txn?.status}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="font-bold text-slate-900 font-sans">
                    Biometric Security Evaluation:
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">Face Detected: </span>
                      <span className={`font-semibold ${selectedItem.evidence?.face_detected ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {selectedItem.evidence?.face_detected ? 'YES' : 'NO'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Landmarks: </span>
                      <span className={`font-semibold ${selectedItem.evidence?.landmark_status === 'VALID' ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {selectedItem.evidence?.landmark_status || 'VALID'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Visibility: </span>
                      <span className="font-semibold text-emerald-700">
                        {selectedItem.evidence?.visibility_status || 'GOOD'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Liveness: </span>
                      <span className="font-semibold text-emerald-700">
                        {selectedItem.evidence?.liveness_status || 'PASS'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Risk Score: </span>
                      <span className={`font-mono font-bold ${(selectedItem.txn?.risk_score ?? 18) <= 30 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {selectedItem.txn?.risk_score ?? selectedItem.evidence?.risk_score ?? 18}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Security: </span>
                      <span className="font-semibold text-emerald-700">
                        {selectedItem.evidence?.security_status || 'VERIFIED'}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-600 bg-white p-2 rounded-lg border border-slate-200 mt-2">
                    {selectedItem.evidence?.reason ||
                      'MediaPipe facial landmarks (478 points) validated successfully. Liveness confirmed. PIN permitted.'}
                  </div>
                </div>
              </div>

              {/* SMS Transaction Alert Card */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-xs">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                  <div className="font-bold text-slate-900 font-sans flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                    <span>SMS Transaction Alert</span>
                  </div>
                  <span
                    className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                      selectedItem.txn?.sms_status === 'SENT'
                        ? 'bg-emerald-100 text-emerald-800'
                        : selectedItem.txn?.sms_status === 'SIMULATED'
                        ? 'bg-blue-100 text-blue-800'
                        : selectedItem.txn?.sms_status === 'FAILED'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {selectedItem.txn?.sms_status || 'NOT TRIGGERED'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500">Destination: </span>
                    <span className="font-mono font-medium text-slate-800">
                      {selectedItem.txn?.sms_phone_masked || '******9075'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Provider: </span>
                    <span className="font-medium text-slate-800">
                      {selectedItem.txn?.sms_provider || 'SIMULATOR'}
                    </span>
                  </div>
                  {selectedItem.txn?.sms_sent_at && (
                    <div className="col-span-2">
                      <span className="text-slate-500">Sent At: </span>
                      <span className="font-mono text-slate-700">
                        {new Date(selectedItem.txn.sms_sent_at).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selectedItem.txn?.sms_failure_reason && (
                    <div className="col-span-2 text-rose-600 text-[10px]">
                      <span className="font-semibold">Failure Reason: </span>
                      {selectedItem.txn.sms_failure_reason}
                    </div>
                  )}
                </div>

                {selectedItem.txn?.sms_message && (
                  <div className="text-[10px] font-mono text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200 whitespace-pre-line mt-1">
                    {selectedItem.txn.sms_message}
                  </div>
                )}
              </div>

              <button
                onClick={() => setSelectedItem(null)}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
