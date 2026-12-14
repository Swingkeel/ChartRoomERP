import React, { useState } from 'react';
import { Check, Sparkles, Upload } from 'lucide-react';
import { api } from '../lib/api.ts';
import { computeTxDedupeHash } from '../lib/bankEngine.ts';
import { formatCurrency } from '../lib/financialEngine.ts';
import type { ParsedBankRow, TaxFlag, TransactionType, WorkspaceSnapshot } from '../shared/types.ts';

interface BankImportViewProps {
  workspace: WorkspaceSnapshot;
  onRefresh: () => Promise<void>;
  onDoneNavigateFinancials: () => void;
}

interface EditableImportRow extends ParsedBankRow {
  include: boolean;
  learnRule: boolean;
}

const SAMPLE_BANK_CSV = [
  'Date,Description,Amount',
  '2026-12-09,"MCMASTER-CARR #4821 ELMHURST IL",-615.40',
  '2026-12-09,"DIGIKEY ELECTRONICS 21899 SK-101",-1284.75',
  '2026-12-10,"ACH DEPOSIT - PELAGIC MARINE ROBOTICS",24000.00',
  '2026-12-10,"RIGOL TECHNOLOGIES MSO5074 OSCILLOSCOPE",-2890.00',
  '2026-12-11,"ALASKA AIRLINES MONTEREY FIELD TEST",-492.00',
  '2026-12-11,"SENDCUTSEND TITANIUM BRACKETS SK-102",-740.00',
].join('\n');

const TAX_FLAGS: TaxFlag[] = [
  'None',
  'R&D Activity',
  'Materials & COGS',
  'Equipment / Section 179',
  'Travel Expense',
  'Vehicle Expense',
  'Home Office',
  'Operating Expense',
];

const CATEGORIES = [
  'Engineering & Product Revenue',
  'Client Payment',
  'Materials & Hardware',
  'Subsea & Electronics R&D',
  'Custom Machining & Fabrication',
  'Engineering Software & Hosting',
  'Shop & Lab Equipment',
  'Travel & Field Trials',
  'Vehicle & Transport',
  'Office & Connectivity',
  'General Operating',
  'Internal Transfer',
];

export const BankImportView: React.FC<BankImportViewProps> = ({
  workspace,
  onRefresh,
  onDoneNavigateFinancials,
}) => {
  const [fileName, setFileName] = useState('');
  const [accountId, setAccountId] = useState(workspace.accounts[0]?.id ?? '');
  const [rows, setRows] = useState<EditableImportRow[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parsePayload = async (name: string, payload: { csvText?: string; fileBase64?: string }) => {
    setError(null);
    setStatusMessage(null);
    setLoading(true);
    try {
      const res = await api.parseBankFile({ fileName: name, ...payload });
      setFileName(name);
      setRows(
        res.rows.map((r) => ({
          ...r,
          include: !r.isDuplicate,
          learnRule: r.txType === 'Expense' || r.txType === 'Asset',
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse bank file.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    const isExcel = file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls');
    if (isExcel) {
      const reader = new FileReader();
      reader.onload = () => {
        void parsePayload(file.name, { fileBase64: String(reader.result || '') });
      };
      reader.readAsDataURL(file);
    } else {
      const text = await file.text();
      await parsePayload(file.name, { csvText: text });
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileSelected(file);
  };

  const handleCommit = async () => {
    const selected = rows.filter((r) => r.include);
    if (selected.length === 0) return;
    setCommitting(true);
    setError(null);
    try {
      const selectedAcc = workspace.accounts.find((a) => a.id === accountId);
      const res = await api.commitBankImport({
        fileName: fileName || 'bank_export.csv',
        sourceAccount: selectedAcc?.name || 'Primary Checking',
        accountId: accountId || null,
        rows: selected.map((r) => ({
          txDate: r.txDate,
          rawDescription: r.rawDescription,
          vendorName: r.vendorName,
          amountCents: r.amountCents,
          txType: r.txType,
          category: r.category,
          isTaxDeductible: r.isTaxDeductible,
          taxFlag: r.taxFlag,
          isRecurring: r.isRecurring,
          matchReason: r.matchReason,
          matchedRuleId: r.matchedRuleId,
          projectId: r.suggestedProjectId,
          dedupeHash: computeTxDedupeHash(r.txDate, r.amountCents, r.rawDescription),
          learnRule: r.learnRule,
        })),
      });
      setRows([]);
      setStatusMessage(
        `Posted ${res.importedCount} transactions to ledger and updated ${res.rulesLearnedCount} vendor categorization rules.`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to commit transactions.');
    } finally {
      setCommitting(false);
    }
  };

  const updateRow = (tempId: string, patch: Partial<EditableImportRow>) => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  };

  const handleToggleRule = async (ruleId: string, current: boolean) => {
    await api.toggleRule(ruleId, !current);
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Bank Import Automation
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Drop CSV or Excel bank exports. Every suggestion is explainable, reviewable, and teaches future imports automatically.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => parsePayload('mercury_sample_dec_2026.csv', { csvText: SAMPLE_BANK_CSV })}
            className="px-3.5 py-2 text-sm font-medium text-sky-700 dark:text-sky-400 bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Load Sample Mercury CSV
          </button>
        </div>
      </div>

      {/* Drop Zone & Target Account Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <label htmlFor="import-account-select" className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Target Account
            </label>
            <select
              id="import-account-select"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {workspace.accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.institution})
                </option>
              ))}
            </select>
          </div>
          <span className="text-xs text-slate-500">Supports .csv, .xlsx, .xls bank & credit card exports</span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
            dragActive
              ? 'border-sky-600 bg-sky-50/50 dark:bg-sky-950/20'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
          }`}
        >
          <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Drag and drop your bank or credit card export here
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            Duplicate rows are automatically flagged before posting.
          </p>
          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer">
            <span>Choose CSV or Excel File</span>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelected(file);
              }}
              className="sr-only"
            />
          </label>
        </div>

        {loading && <p className="text-xs text-slate-500">Parsing and running categorization rules...</p>}
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4" />
              {statusMessage}
            </span>
            <button
              type="button"
              onClick={onDoneNavigateFinancials}
              className="text-xs font-medium text-emerald-800 dark:text-emerald-300 underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Financial Dashboard
            </button>
          </div>
        )}
      </div>

      {/* Review & Approve Imported Rows */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Review Categorization ({fileName})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {rows.filter((r) => r.include).length} selected to post · Adjust any category or project before approving.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCommit}
              disabled={committing || rows.filter((r) => r.include).length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {committing ? 'Posting...' : `Approve & Post (${rows.filter((r) => r.include).length})`}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">Post</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Vendor & Explanation</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Tax Flag</th>
                  <th className="py-2.5 px-3">Project</th>
                  <th className="py-2.5 px-3">Learn Rule</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((row) => (
                  <tr key={row.tempId} className={row.isDuplicate ? 'opacity-50 bg-slate-50 dark:bg-slate-950/50' : ''}>
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        checked={row.include}
                        onChange={(e) => updateRow(row.tempId, { include: e.target.checked })}
                        aria-label={`Include ${row.vendorName}`}
                      />
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">{row.txDate}</td>
                    <td className="py-3 px-3 max-w-[260px]">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {row.vendorName}
                        {row.isRecurring ? ' · Recurring' : ''}
                        {row.isDuplicate ? ' · Duplicate' : ''}
                      </div>
                      <div className="text-slate-500 truncate">{row.rawDescription}</div>
                      <div className="text-sky-700 dark:text-sky-400 mt-0.5 flex items-center gap-1">
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{row.matchReason}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={row.category}
                        onChange={(e) => {
                          const val = e.target.value;
                          const nextType: TransactionType =
                            val === 'Internal Transfer'
                              ? 'Transfer'
                              : row.amountCents > 0
                                ? 'Income'
                                : val === 'Shop & Lab Equipment'
                                  ? 'Asset'
                                  : 'Expense';
                          updateRow(row.tempId, { category: val, txType: nextType });
                        }}
                        aria-label={`Category for ${row.vendorName}`}
                        className="min-w-[165px] px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={row.taxFlag}
                        onChange={(e) =>
                          updateRow(row.tempId, {
                            taxFlag: e.target.value as TaxFlag,
                            isTaxDeductible: e.target.value !== 'None',
                          })
                        }
                        aria-label={`Tax flag for ${row.vendorName}`}
                        className="min-w-[140px] px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {TAX_FLAGS.map((tf) => (
                          <option key={tf} value={tf}>
                            {tf}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={row.suggestedProjectId ?? ''}
                        onChange={(e) => updateRow(row.tempId, { suggestedProjectId: e.target.value || null })}
                        aria-label={`Project for ${row.vendorName}`}
                        className="min-w-[96px] px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        <option value="">General</option>
                        {workspace.projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={row.learnRule}
                        disabled={row.txType === 'Income' || row.txType === 'Transfer'}
                        onChange={(e) => updateRow(row.tempId, { learnRule: e.target.checked })}
                        aria-label={`Learn rule for ${row.vendorName}`}
                      />
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                        row.amountCents >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatCurrency(row.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Learned Vendor Rules (Explainable & Reversible) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Learned Vendor Categorization Rules ({workspace.rules.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Every rule is transparent and reversible. Pause or adjust any vendor rule at any time.
          </p>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {workspace.rules.map((rule) => (
            <div key={rule.id} className="px-5 py-3 flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {rule.normalizedVendor} → {rule.category}
                </p>
                <p className="text-slate-500 mt-0.5">
                  Tax Flag: {rule.taxFlag} · Matched {rule.confidenceHits}x · {rule.explanation}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleToggleRule(rule.id, rule.isActive)}
                className={`px-3 py-1 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  rule.isActive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {rule.isActive ? 'Active' : 'Paused'}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
