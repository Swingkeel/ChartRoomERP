import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../lib/api.ts';
import { previewRuleMatchCount } from '../lib/bankEngine.ts';
import {
  canTypeBeTaxDeductible,
  CORPORATE_CATEGORIES,
  getCategoryDef,
  normalizeTaxFlagForType,
  TAX_FLAGS,
  TRANSACTION_TYPES,
} from '../lib/taxCategories.ts';
import type {
  CategorizationRule,
  FinancialAccount,
  Project,
  RuleDirection,
  RuleMatchMode,
  TaxFlag,
  Transaction,
  TransactionType,
} from '../shared/types.ts';

export interface RuleDraftPrefill {
  vendorPattern?: string;
  normalizedVendor?: string;
  category?: string;
  txType?: TransactionType;
  taxFlag?: TaxFlag;
  isTaxDeductible?: boolean;
  accountId?: string | null;
  projectId?: string | null;
  direction?: RuleDirection;
}

interface RuleBuilderModalProps {
  rule?: CategorizationRule | null;
  prefill?: RuleDraftPrefill | null;
  accounts: FinancialAccount[];
  projects: Project[];
  transactions: Transaction[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const RuleBuilderModal: React.FC<RuleBuilderModalProps> = ({
  rule,
  prefill,
  accounts,
  projects,
  transactions,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(rule);
  const initialCategory =
    rule?.category ?? prefill?.category ?? CORPORATE_CATEGORIES[0].category;
  const initialDef = getCategoryDef(initialCategory);

  const [vendorPattern, setVendorPattern] = useState(
    rule?.vendorPattern ?? prefill?.vendorPattern ?? '',
  );
  const [matchMode, setMatchMode] = useState<RuleMatchMode>(rule?.matchMode ?? 'contains');
  const [normalizedVendor, setNormalizedVendor] = useState(
    rule?.normalizedVendor ?? prefill?.normalizedVendor ?? '',
  );
  const [category, setCategory] = useState(initialCategory);
  const [txType, setTxType] = useState<TransactionType>(
    rule?.txType ?? prefill?.txType ?? initialDef?.defaultTxType ?? 'Expense',
  );
  const [taxFlag, setTaxFlag] = useState<TaxFlag>(
    rule?.taxFlag ?? prefill?.taxFlag ?? initialDef?.defaultTaxFlag ?? 'Operating Expense',
  );
  const [isTaxDeductible, setIsTaxDeductible] = useState(
    rule?.isTaxDeductible ??
      prefill?.isTaxDeductible ??
      initialDef?.isTaxDeductible ??
      true,
  );
  const [accountId, setAccountId] = useState<string>(
    rule?.accountId ?? prefill?.accountId ?? '',
  );
  const [direction, setDirection] = useState<RuleDirection>(
    rule?.direction ?? prefill?.direction ?? 'any',
  );
  const [minDollars, setMinDollars] = useState(
    rule?.minAmountCents != null ? (rule.minAmountCents / 100).toFixed(2) : '',
  );
  const [maxDollars, setMaxDollars] = useState(
    rule?.maxAmountCents != null ? (rule.maxAmountCents / 100).toFixed(2) : '',
  );
  const [projectId, setProjectId] = useState<string>(
    rule?.projectId ?? prefill?.projectId ?? '',
  );
  const [priority, setPriority] = useState<number>(rule?.priority ?? 50);
  const [explanation, setExplanation] = useState(
    rule?.explanation ?? 'Custom categorization rule',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parseDollarsCents = (raw: string): number | null => {
    const cleaned = raw.trim().replace(/[^0-9.]/g, '');
    if (!cleaned) return null;
    const val = Number.parseFloat(cleaned);
    if (Number.isNaN(val)) return null;
    return Math.round(val * 100);
  };

  const liveMatchCount = useMemo(() => {
    const draftRule: CategorizationRule = {
      id: rule?.id ?? 'draft',
      vendorPattern: vendorPattern.trim(),
      matchMode,
      normalizedVendor: normalizedVendor.trim() || vendorPattern.trim(),
      category,
      txType,
      isTaxDeductible,
      taxFlag,
      accountId: accountId || null,
      direction,
      minAmountCents: parseDollarsCents(minDollars),
      maxAmountCents: parseDollarsCents(maxDollars),
      projectId: projectId || null,
      priority,
      confidenceHits: 0,
      explanation,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    return previewRuleMatchCount(draftRule, transactions);
  }, [
    rule?.id,
    vendorPattern,
    matchMode,
    normalizedVendor,
    category,
    txType,
    isTaxDeductible,
    taxFlag,
    accountId,
    direction,
    minDollars,
    maxDollars,
    projectId,
    priority,
    explanation,
    transactions,
  ]);

  const handleCategorySelect = (nextCategory: string) => {
    setCategory(nextCategory);
    const def = getCategoryDef(nextCategory);
    if (def) {
      setTxType(def.defaultTxType);
      setTaxFlag(def.defaultTaxFlag);
      setIsTaxDeductible(def.isTaxDeductible);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPattern = vendorPattern.trim();
    if (!trimmedPattern) {
      setError('Keyword or vendor match pattern is required.');
      return;
    }

    const minAmountCents = parseDollarsCents(minDollars);
    const maxAmountCents = parseDollarsCents(maxDollars);
    if (minAmountCents !== null && maxAmountCents !== null && minAmountCents > maxAmountCents) {
      setError('Minimum amount cannot exceed maximum amount.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const normalized = normalizeTaxFlagForType(txType, taxFlag, isTaxDeductible);
      const payload = {
        vendorPattern: trimmedPattern,
        matchMode,
        normalizedVendor: normalizedVendor.trim() || trimmedPattern,
        category,
        txType,
        isTaxDeductible: normalized.isTaxDeductible,
        taxFlag: normalized.taxFlag,
        accountId: accountId || null,
        direction,
        minAmountCents,
        maxAmountCents,
        projectId: projectId || null,
        priority: Number.isFinite(priority) ? priority : 50,
        explanation: explanation.trim() || `Matched "${trimmedPattern}" rule`,
      };
      if (isEdit && rule) {
        await api.updateRule(rule.id, payload);
      } else {
        await api.createRule(payload);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save categorization rule.');
    } finally {
      setSaving(false);
    }
  };

  const categoryChoices = useMemo(() => {
    const names = CORPORATE_CATEGORIES.map((c) => c.category);
    if (!names.includes(category)) {
      return [category, ...names];
    }
    return names;
  }, [category]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rule-modal-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 id="rule-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isEdit ? 'Edit Categorization Rule' : 'New Categorization Rule'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Match bank statement descriptions by keyword, account, direction, and dollar amount.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rule dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="rule-pattern" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Match Keyword / Description Pattern
              </label>
              <input
                id="rule-pattern"
                type="text"
                required
                placeholder="e.g. godaddy, cloudflare, us bank cc autopay"
                value={vendorPattern}
                onChange={(e) => setVendorPattern(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rule-match-mode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Match Mode
              </label>
              <select
                id="rule-match-mode"
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as RuleMatchMode)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="contains">Contains</option>
                <option value="startsWith">Starts With</option>
                <option value="exact">Exact Match</option>
                <option value="regex">Regex</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rule-vendor-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Clean Vendor Name
              </label>
              <input
                id="rule-vendor-name"
                type="text"
                placeholder="e.g. GoDaddy"
                value={normalizedVendor}
                onChange={(e) => setNormalizedVendor(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rule-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Assigned Category
              </label>
              <select
                id="rule-category"
                value={category}
                onChange={(e) => handleCategorySelect(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {categoryChoices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="rule-tx-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Transaction Type
              </label>
              <select
                id="rule-tx-type"
                value={txType}
                onChange={(e) => {
                  const next = e.target.value as TransactionType;
                  const normalized = normalizeTaxFlagForType(
                    next,
                    taxFlag,
                    isTaxDeductible,
                    direction === 'inflow' ? 1 : direction === 'outflow' ? -1 : undefined,
                  );
                  setTxType(next);
                  setTaxFlag(normalized.taxFlag);
                  setIsTaxDeductible(normalized.isTaxDeductible);
                }}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {TRANSACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t === 'Asset' ? 'Asset / Equipment' : t === 'Transfer' ? 'Transfer (Excluded)' : t}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="rule-tax-flag" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CPA Tax Classification
              </label>
              <select
                id="rule-tax-flag"
                value={taxFlag}
                disabled={!canTypeBeTaxDeductible(txType)}
                onChange={(e) => {
                  const next = e.target.value as TaxFlag;
                  const normalized = normalizeTaxFlagForType(txType, next, next !== 'None');
                  setTaxFlag(normalized.taxFlag);
                  setIsTaxDeductible(normalized.isTaxDeductible);
                }}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
              >
                {TAX_FLAGS.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Optional Conditions &amp; Scope
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="rule-account" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Specific Account
                </label>
                <select
                  id="rule-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">All Accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.last4 ? ` ····${a.last4}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rule-direction" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Amount Direction
                </label>
                <select
                  id="rule-direction"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as RuleDirection)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="any">Any Direction</option>
                  <option value="outflow">Outflow / Charge Only</option>
                  <option value="inflow">Inflow / Credit Only</option>
                </select>
              </div>
              <div>
                <label htmlFor="rule-project" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Auto-Assign Project
                </label>
                <select
                  id="rule-project"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">General / Unassigned</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="rule-min" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Min Amount (USD)
                </label>
                <input
                  id="rule-min"
                  type="text"
                  placeholder="Optional"
                  value={minDollars}
                  onChange={(e) => setMinDollars(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="rule-max" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Max Amount (USD)
                </label>
                <input
                  id="rule-max"
                  type="text"
                  placeholder="Optional"
                  value={maxDollars}
                  onChange={(e) => setMaxDollars(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="rule-priority" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Priority (Higher Runs First)
                </label>
                <input
                  id="rule-priority"
                  type="number"
                  min={1}
                  max={999}
                  value={priority}
                  onChange={(e) => setPriority(Number.parseInt(e.target.value || '50', 10) || 50)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="rule-explanation" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Rule Note / CPA Explanation
            </label>
            <input
              id="rule-explanation"
              type="text"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">
              Live Test Match Against Existing Ledger
            </span>
            <span className="font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400">
              Matches {liveMatchCount} existing {liveMatchCount === 1 ? 'transaction' : 'transactions'}
            </span>
          </div>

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
              {saving ? 'Saving Rule...' : isEdit ? 'Save Rule Changes' : 'Create Rule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
