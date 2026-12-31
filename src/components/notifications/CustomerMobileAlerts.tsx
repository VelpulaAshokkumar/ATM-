import React, { useState, useEffect } from 'react';
import { CustomerNotification } from '../../types/database.js';
import { Smartphone, Bell, ShieldAlert, CheckCircle, RefreshCw, Lock, ArrowUpRight } from 'lucide-react';

interface CustomerMobileAlertsProps {
  customerName?: string;
  accountNumberMasked?: string;
  refreshTrigger?: number;
}

export const CustomerMobileAlerts: React.FC<CustomerMobileAlertsProps> = ({
  customerName = 'Aditya Sharma',
  accountNumberMasked = '******512',
  refreshTrigger,
}) => {
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [cardLocked, setCardLocked] = useState(false);

  const fetchNotifications = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setNotifications(data);
      }
    } catch (err) {
      console.error('Failed to fetch notifications', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 3000);
    return () => clearInterval(interval);
  }, [refreshTrigger]);

  return (
    <div className="w-full max-w-sm mx-auto bg-slate-900 border border-slate-800 rounded-3xl p-3 shadow-2xl flex flex-col text-slate-100">
      {/* Phone Header Bar */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/80 mb-2">
        <div className="flex items-center gap-1.5">
          <Smartphone className="w-3.5 h-3.5 text-blue-400" />
          <span className="text-xs font-semibold text-slate-200">Customer Mobile Alert Device</span>
        </div>
        <button
          onClick={fetchNotifications}
          disabled={loading}
          className="text-slate-400 hover:text-slate-200 p-1 rounded transition-colors"
          title="Refresh alerts"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Customer Quick Profile */}
      <div className="px-3 py-2 bg-slate-950/60 rounded-xl border border-slate-800/60 mb-3 flex items-center justify-between">
        <div>
          <div className="text-xs font-medium text-slate-200">{customerName}</div>
          <div className="text-[11px] font-mono text-slate-400">Acc {accountNumberMasked}</div>
        </div>
        <button
          onClick={() => setCardLocked(!cardLocked)}
          className={`flex items-center gap-1 text-[10px] font-medium px-2 py-1 rounded border transition-colors ${
            cardLocked
              ? 'bg-rose-950/60 text-rose-300 border-rose-800'
              : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
          }`}
        >
          <Lock className="w-2.5 h-2.5" />
          <span>{cardLocked ? 'Card Locked' : 'Instant Lock'}</span>
        </button>
      </div>

      {/* Notifications Scroll Area */}
      <div className="flex-1 overflow-y-auto max-h-[380px] space-y-2.5 pr-1">
        {notifications.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500">
            <Bell className="w-6 h-6 mx-auto mb-2 opacity-40" />
            No new transaction or security alerts.
          </div>
        ) : (
          notifications.map((notif) => {
            const isAlert = notif.notification_type === 'SECURITY_ALERT';
            const timeStr = new Date(notif.created_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={notif.notification_id}
                className={`p-3 rounded-xl border transition-all ${
                  isAlert
                    ? 'bg-rose-950/40 border-rose-800/60 text-rose-100 shadow-sm'
                    : 'bg-slate-950/50 border-slate-800 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <div className="flex items-center gap-1.5 font-medium text-xs">
                    {isAlert ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : (
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span className={isAlert ? 'text-rose-300 font-semibold' : 'text-emerald-300'}>
                      {notif.title}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {timeStr}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed font-sans">
                  {notif.message}
                </p>
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                  <span>ID: {notif.notification_id}</span>
                  <span className="flex items-center gap-0.5 text-blue-400">
                    Apex Mobile Push <ArrowUpRight className="w-2.5 h-2.5" />
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="mt-2 pt-2 border-t border-slate-800/60 text-center text-[10px] text-slate-500">
        Simulated 24/7 Real-Time Fraud Dispatch Engine
      </div>
    </div>
  );
};
