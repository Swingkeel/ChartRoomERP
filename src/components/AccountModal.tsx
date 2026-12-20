import React, { useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { FinancialAccount } from '../shared/types.ts';

interface AccountModalProps {
  account?: FinancialAccount | null;
  onClose: () => void;
  onSaved: (saved: FinancialAccount) => Promise<void> | void;
}

const ACCOUNT_TYPES: FinancialAccount['accountType'][] = [
  'Checking',
  'Credit Card',
  'Savings',
  'Asset',
  'Liability',
];

export const AccountModal: React.FC<AccountModalProps> = ({ account, onClose, onSaved }) => {
  const isEdit = Boolean(account);
  const [name, setName] = useState(account?.name ?? '');
  const [accountType, setAccountType] = useState<FinancialAccount['accountType']>(
    account?.accountType ?? 'Checking',
  );
  const [institution, setInstitution] = useState(account?.institution ?? 'US Bank');
  const [last4, setLast4] = useState(account?.last4 ?? '');
  const [balanceDollars, setBalanceDollars] = useState(
    account ? (account.balanceCents / 100).toFixed(2) : '0.00',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Account name is required.');
      return;
    }
    const parsedBalance = Number.parseFloat(balanceDollars.replace(/[^0-9.-]/g, ''));
    const balanceCents = Number.isNaN(parsedBalance) ? 0 : Math.round(parsedBalance * 100);
    const cleanedLast4 = last4.replace(/\D/g, '').slice(-4);

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: trimmedName,
        accountType,
        institution: institution.trim() || 'Bank',
        last4: cleanedLast4 || undefined,
        balanceCents,
      };
      const res = isEdit && account
        ? await api.updateAccount(account.id, payload)
        : await api.createAccount(payload);
      await onSaved(res.account);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save financial account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2 id="account-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {isEdit ? 'Edit Financial Account' : 'Add Financial Account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm">
          <div>
            <label htmlFor="acc-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Account Name
            </label>
            <input
              id="acc-name"
              type="text"
              required
              placeholder="e.g. US Bank Business Checking"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Account Type
              </label>
              <select
                id="acc-type"
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as FinancialAccount['accountType'])}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="acc-last4" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Last 4 Digits (Optional)
              </label>
              <input
                id="acc-last4"
                type="text"
                maxLength={4}
                placeholder="4821"
                value={last4}
                onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-institution" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Institution
              </label>
              <input
                id="acc-institution"
                type="text"
                placeholder="US Bank"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="acc-balance" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Current Balance (USD)
              </label>
              <input
                id="acc-balance"
                type="text"
                value={balanceDollars}
                onChange={(e) => setBalanceDollars(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <p className="text-xs text-slate-500">
            {accountType === 'Credit Card' || accountType === 'Liability'
              ? 'For Credit Cards, enter $0.00 (or negative for an existing balance owed). Imported card charges automatically decrease balance; card payments increase it toward $0.'
              : 'Enter your starting or current cash balance. Deposits increase it and expenses or transfers out decrease it.'}
          </p>

          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {saving ? 'Saving...' : isEdit ? 'Save Account' : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
