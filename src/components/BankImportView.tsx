import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Edit3,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { computeTxDedupeHash, previewRuleMatchCount } from '../lib/bankEngine.ts';
import { formatCurrency } from '../lib/financialEngine.ts';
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
  ParsedBankRow,
  TaxFlag,
  TransactionType,
  WorkspaceSnapshot,
} from '../shared/types.ts';
import { AccountModal } from './AccountModal.tsx';
import { RuleBuilderModal, type RuleDraftPrefill } from './RuleBuilderModal.tsx';

interface BankImportViewProps {
  workspace: WorkspaceSnapshot;
  onRefresh: () => Promise<void>;
  onDoneNavigateFinancials: () => void;
}

interface EditableImportRow extends ParsedBankRow {
  include: boolean;
  learnRule: boolean;
}

interface LastUploadPayload {
  fileName: string;
  csvText?: string;
  fileBase64?: string;
}

const SAMPLE_CHECKING_CSV = [
  'Date,Transaction,Name,Memo,Amount',
  '2025-11-03,DEBIT,"GODADDY.COM *3921849 TEMPE AZ","Website domain & hosting",-189.00',
  '2025-11-04,DEBIT,"CLOUDFLARE *PRO PLAN SAN FRANCISCO CA","DNS & web hosting",-45.00',
  '2025-11-06,DEBIT,"MCMASTER-CARR #4821 ELMHURST IL","316SS Fasteners",-615.40',
  '2025-11-08,CREDIT,"ACH DEPOSIT - PELAGIC MARINE ROBOTICS","Milestone payment",18500.00',
  '2025-11-12,DEBIT,"US BANK CC AUTOPAY PAYMENT THANK YOU","Card balance payment",-1250.00',
].join('\n');

const SAMPLE_CREDIT_CARD_CSV = [
  'Date,Description,Amount',
  '2025-11-05,"AWS CLOUD SERVICES AMAZON.COM",214.80',
  '2025-11-09,"RUTHS CHRIS CLIENT DINNER",180.00',
  '2025-11-10,"UPWORK *EMBEDDED CONTRACTOR",950.00',
  '2025-11-12,"ONLINE PAYMENT - THANK YOU",-1250.00',
].join('\n');

export const BankImportView: React.FC<BankImportViewProps> = ({
  workspace,
  onRefresh,
  onDoneNavigateFinancials,
}) => {
  const [fileName, setFileName] = useState('');
  const [lastUpload, setLastUpload] = useState<LastUploadPayload | null>(null);
  const [accountId, setAccountId] = useState(workspace.accounts[0]?.id ?? '');
  const [invertSignsOverride, setInvertSignsOverride] = useState<boolean | undefined>(undefined);
  const [appliedInvertSigns, setAppliedInvertSigns] = useState(false);
  const [suggestedInvertNotice, setSuggestedInvertNotice] = useState(false);
  const [suggestedAccountId, setSuggestedAccountId] = useState<string | null>(null);

  const [rows, setRows] = useState<EditableImportRow[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [reapplyingRules, setReapplyingRules] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingRule, setEditingRule] = useState<CategorizationRule | null>(null);
  const [prefillRule, setPrefillRule] = useState<RuleDraftPrefill | null>(null);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'needs_review'>('all');

  useEffect(() => {
    if (!accountId && workspace.accounts.length > 0) {
      setAccountId(workspace.accounts[0].id);
    } else if (accountId && !workspace.accounts.some((a) => a.id === accountId)) {
      setAccountId(workspace.accounts[0]?.id ?? '');
    }
  }, [workspace.accounts, accountId]);

  const selectedAccount = useMemo(
    () => workspace.accounts.find((a) => a.id === accountId) ?? null,
    [workspace.accounts, accountId],
  );

  const parsePayload = async (
    payload: LastUploadPayload,
    opts?: { targetAccId?: string; invertOverride?: boolean },
  ) => {
    const nextAccId = opts?.targetAccId !== undefined ? opts.targetAccId : accountId;
    const nextInvert = opts && 'invertOverride' in opts ? opts.invertOverride : invertSignsOverride;

    setError(null);
    setStatusMessage(null);
    setLoading(true);
    setLastUpload(payload);
    try {
      const res = await api.parseBankFile({
        fileName: payload.fileName,
        csvText: payload.csvText,
        fileBase64: payload.fileBase64,
        accountId: nextAccId || null,
        invertSigns: nextInvert,
      });
      setFileName(payload.fileName);
      setAppliedInvertSigns(res.appliedInvertSigns);
      setSuggestedInvertNotice(res.suggestedInvertSigns);
      setSuggestedAccountId(
        res.suggestedAccountId && res.suggestedAccountId !== nextAccId ? res.suggestedAccountId : null,
      );
      setRows(
        res.rows.map((r) => ({
          ...r,
          include: !r.isDuplicate,
          learnRule: r.txType === 'Expense' || r.txType === 'Asset',
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse bank statement.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setInvertSignsOverride(undefined);
    const isExcel = file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls');
    if (isExcel) {
      const reader = new FileReader();
      reader.onload = () => {
        void parsePayload(
          { fileName: file.name, fileBase64: String(reader.result || '') },
          { invertOverride: undefined },
        );
      };
      reader.readAsDataURL(file);
    } else {
      const text = await file.text();
      await parsePayload({ fileName: file.name, csvText: text }, { invertOverride: undefined });
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileSelected(file);
  };

  const handleAccountChange = (nextId: string) => {
    setAccountId(nextId);
    setInvertSignsOverride(undefined);
    if (lastUpload && rows.length > 0) {
      void parsePayload(lastUpload, { targetAccId: nextId, invertOverride: undefined });
    }
  };

  const handleToggleInvertSigns = () => {
    const nextVal = !appliedInvertSigns;
    setInvertSignsOverride(nextVal);
    if (lastUpload) {
      void parsePayload(lastUpload, { invertOverride: nextVal });
    }
  };

  const handleCommit = async () => {
    const selected = rows.filter((r) => r.include);
    if (selected.length === 0) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await api.commitBankImport({
        fileName: fileName || 'bank_export.csv',
        sourceAccount: selectedAccount?.name || 'Primary Checking',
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
          matchedTransferId: r.matchedTransferId ?? null,
          projectId: r.suggestedProjectId,
          confidenceLevel: r.confidenceLevel,
          reviewStatus: r.reviewStatus,
          confidenceReason: r.confidenceReason,
          dedupeHash: computeTxDedupeHash(
            r.txDate,
            r.amountCents,
            r.rawDescription,
            accountId || null,
            r.externalFitId,
          ),
          learnRule: r.learnRule,
        })),
      });
      setRows([]);
      setLastUpload(null);
      const transferNote =
        res.transfersLinkedCount > 0
          ? ` Linked ${res.transfersLinkedCount} cross-account transfer${res.transfersLinkedCount === 1 ? '' : 's'} (excluded from expenses).`
          : '';
      setStatusMessage(
        `Posted ${res.importedCount} transactions to ${selectedAccount?.name ?? 'ledger'} and updated ${res.rulesLearnedCount} vendor rules.${transferNote}`,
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
    setError(null);
    try {
      await api.toggleRule(ruleId, !current);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update rule.');
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    setError(null);
    try {
      await api.deleteRule(ruleId);
      setConfirmDeleteRuleId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete rule.');
    }
  };

  const handleReapplyRules = async () => {
    setReapplyingRules(true);
    setError(null);
    try {
      const res = await api.applyRulesToLedger();
      setStatusMessage(
        `Re-evaluated active rules across existing transactions: ${res.updatedCount} ledger ${res.updatedCount === 1 ? 'entry' : 'entries'} updated.`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to re-apply rules.');
    } finally {
      setReapplyingRules(false);
    }
  };

  const ruleMatchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rule of workspace.rules) {
      counts.set(rule.id, previewRuleMatchCount(rule, workspace.transactions));
    }
    return counts;
  }, [workspace.rules, workspace.transactions]);

  const categoryOptions = useMemo(() => {
    const names = new Set(CORPORATE_CATEGORIES.map((c) => c.category));
    workspace.rules.forEach((r) => {
      if (r.category) names.add(r.category);
    });
    return Array.from(names);
  }, [workspace.rules]);

  const accountsById = useMemo(
    () => new Map(workspace.accounts.map((a) => [a.id, a])),
    [workspace.accounts],
  );

  const transferCount = rows.filter((r) => r.include && r.txType === 'Transfer').length;
  const duplicateCount = rows.filter((r) => r.isDuplicate).length;
  const needsReviewCount = rows.filter((r) => r.reviewStatus === 'needs_review').length;
  const verifyCount = rows.filter((r) => r.confidenceLevel === 'medium' && r.reviewStatus !== 'verified').length;
  const visibleRows = reviewFilter === 'needs_review' ? rows.filter((r) => r.reviewStatus === 'needs_review') : rows;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Bank Import &amp; Reconciliation
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Import CSV, Excel, or OFX/QFX statements per account. Checking-to-credit-card payments are linked as non-expense transfers automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const checkingAcc = workspace.accounts.find((a) => a.accountType === 'Checking');
              const target = checkingAcc?.id ?? accountId;
              if (checkingAcc) setAccountId(checkingAcc.id);
              setInvertSignsOverride(false);
              void parsePayload(
                { fileName: 'usbank_checking_nov_2025.csv', csvText: SAMPLE_CHECKING_CSV },
                { targetAccId: target, invertOverride: false },
              );
            }}
            className="px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-400 bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Sample Checking CSV
          </button>
          <button
            type="button"
            onClick={() => {
              const cardAcc = workspace.accounts.find((a) => a.accountType === 'Credit Card');
              const target = cardAcc?.id ?? accountId;
              if (cardAcc) setAccountId(cardAcc.id);
              setInvertSignsOverride(undefined);
              void parsePayload(
                { fileName: 'usbank_credit_card_nov_2025.csv', csvText: SAMPLE_CREDIT_CARD_CSV },
                { targetAccId: target, invertOverride: undefined },
              );
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Sample Credit Card CSV
          </button>
        </div>
      </div>

      {/* Empty Accounts Prompt */}
      {workspace.accounts.length === 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <div>
              <p className="font-medium">No financial accounts configured yet.</p>
              <p className="mt-0.5 opacity-90">
                Create your Checking and Credit Card accounts first so ChartroomERP separates balances, avoids duplicate hashes, and links card payments accurately.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAccountModal(true)}
            className="px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Financial Account
          </button>
        </div>
      )}

      {/* Drop Zone & Target Account Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="import-account-select" className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Target Account
            </label>
            <select
              id="import-account-select"
              value={accountId}
              onChange={(e) => handleAccountChange(e.target.value)}
              className="px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg max-w-[300px]"
            >
              {workspace.accounts.length === 0 ? (
                <option value="">Unassigned (Create an account)</option>
              ) : (
                workspace.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} · {acc.accountType}
                    {acc.last4 ? ` ····${acc.last4}` : ''} ({formatCurrency(acc.balanceCents)})
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => setShowAccountModal(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Account
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>Supports .csv, .xlsx, .xls, .ofx, .qfx</span>
            {rows.length > 0 && (
              <button
                type="button"
                onClick={handleToggleInvertSigns}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap ${
                  appliedInvertSigns
                    ? 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                }`}
              >
                Sign Convention: {appliedInvertSigns ? 'Inverted (Positive Charges)' : 'Standard (Charges Negative)'}
              </button>
            )}
          </div>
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
            Drag and drop your US Bank, Checking, or Credit Card export here
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            Duplicate rows, credit card sign inversions, and cross-account transfer pairs are detected automatically before posting.
          </p>
          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer">
            <span>Choose CSV, Excel, or OFX/QFX File</span>
            <input
              type="file"
              accept=".csv,.xlsx,.xls,.ofx,.qfx"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelected(file);
                e.target.value = '';
              }}
              className="sr-only"
            />
          </label>
        </div>

        {loading && <p className="text-xs text-slate-500">Parsing statement, checking transfer pairs, and running categorization rules...</p>}
        {suggestedAccountId && (
          <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 flex items-center justify-between gap-3 text-xs text-sky-900 dark:text-sky-200">
            <span>
              OFX/QFX account identifier matches{' '}
              <strong>{accountsById.get(suggestedAccountId)?.name ?? 'another account'}</strong>.
            </span>
            <button
              type="button"
              onClick={() => handleAccountChange(suggestedAccountId)}
              className="px-2.5 py-1 font-medium bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              Switch Target Account
            </button>
          </div>
        )}
        {suggestedInvertNotice && appliedInvertSigns && rows.length > 0 && (
          <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-sky-900 dark:text-sky-200">
            <span>
              Credit card export detected positive purchase amounts and negative payments — automatically inverted signs so purchases record as expenses and payments as transfers.
            </span>
            <button
              type="button"
              onClick={handleToggleInvertSigns}
              className="px-2.5 py-1 font-medium bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              Use Raw Signs Instead
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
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
                {rows.filter((r) => r.include).length} selected for {selectedAccount?.name ?? 'Ledger'}
                {transferCount > 0 ? ` · ${transferCount} linked non-expense transfer${transferCount === 1 ? '' : 's'}` : ''}
                {duplicateCount > 0 ? ` · ${duplicateCount} duplicate skipped` : ''}
                {needsReviewCount > 0 ? ` · ${needsReviewCount} needs review` : ''}
                {verifyCount > 0 ? ` · ${verifyCount} verify` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {needsReviewCount > 0 && (
                <button
                  type="button"
                  onClick={() => setReviewFilter((f) => (f === 'needs_review' ? 'all' : 'needs_review'))}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
                    reviewFilter === 'needs_review'
                      ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200'
                      : 'border-amber-200 bg-white text-amber-800 dark:border-amber-900 dark:bg-slate-950 dark:text-amber-300'
                  }`}
                >
                  {reviewFilter === 'needs_review' ? 'Show All Rows' : `Needs Review (${needsReviewCount})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRows([]);
                  setLastUpload(null);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer"
              >
                Discard Preview
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || rows.filter((r) => r.include).length === 0}
                className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                {committing ? 'Posting...' : `Approve & Post (${rows.filter((r) => r.include).length})`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                  <th className="py-2.5 pl-3 pr-1.5">Post</th>
                  <th className="py-2.5 px-1.5 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-1.5">Vendor &amp; Match</th>
                  <th className="py-2.5 px-1.5">Type</th>
                  <th className="py-2.5 px-1.5">Category</th>
                  <th className="py-2.5 px-1.5">Tax Flag</th>
                  <th className="py-2.5 px-1.5">Project</th>
                  <th className="py-2.5 px-1 text-center">Learn</th>
                  <th className="py-2.5 px-1 text-center">Rule</th>
                  <th className="py-2.5 pl-1.5 pr-3 text-right whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleRows.map((row) => (
                  <tr
                    key={row.tempId}
                    className={
                      row.isDuplicate
                        ? 'opacity-50 bg-slate-50 dark:bg-slate-950/50'
                        : row.txType === 'Transfer'
                          ? 'bg-slate-50/60 dark:bg-slate-950/30'
                          : ''
                    }
                  >
                    <td className="py-3 pl-3 pr-1.5">
                      <input
                        type="checkbox"
                        checked={row.include}
                        onChange={(e) => updateRow(row.tempId, { include: e.target.checked })}
                        aria-label={`Include ${row.vendorName}`}
                      />
                    </td>
                    <td className="py-3 px-1.5 font-mono tabular-nums whitespace-nowrap">{row.txDate}</td>
                    <td className="py-3 px-1.5 max-w-[195px]">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {row.vendorName}
                        {row.isRecurring ? ' · Recurring' : ''}
                        {row.isDuplicate ? ' · Duplicate' : ''}
                      </div>
                      <div className="text-slate-500 truncate">{row.rawDescription}</div>
                      {row.matchedTransferSummary ? (
                        <div className="text-emerald-700 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
                          <ArrowLeftRight className="w-3 h-3 shrink-0" />
                          <span className="truncate">Linked with {row.matchedTransferSummary}</span>
                        </div>
                      ) : (
                        <div className="mt-0.5 flex items-center gap-1 min-w-0">
                          <span
                            title={row.confidenceReason || row.matchReason}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                              row.reviewStatus === 'needs_review'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                : row.reviewStatus === 'verified'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                            }`}
                          >
                            {row.reviewStatus === 'needs_review'
                              ? 'Needs Review'
                              : row.reviewStatus === 'verified'
                                ? 'Verified'
                                : 'Verify'}
                          </span>
                          <Sparkles className="w-3 h-3 shrink-0 text-slate-400" />
                          <span className="text-slate-500 truncate" title={row.confidenceReason || row.matchReason}>
                            {row.confidenceReason || row.matchReason}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-1.5">
                      <select
                        value={row.txType}
                        onChange={(e) => {
                          const nextType = e.target.value as TransactionType;
                          const normalized = normalizeTaxFlagForType(
                            nextType,
                            row.taxFlag,
                            row.isTaxDeductible,
                            row.amountCents,
                          );
                          updateRow(row.tempId, {
                            txType: nextType,
                            taxFlag: normalized.taxFlag,
                            isTaxDeductible: normalized.isTaxDeductible,
                            learnRule: canTypeBeTaxDeductible(nextType),
                            confidenceLevel: 'high',
                            reviewStatus: 'verified',
                            confidenceReason: 'Manually reviewed before posting',
                          });
                        }}
                        aria-label={`Type for ${row.vendorName}`}
                        className="w-[88px] px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {TRANSACTION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-1.5">
                      <select
                        value={categoryOptions.includes(row.category) ? row.category : 'General Operating'}
                        onChange={(e) => {
                          const val = e.target.value;
                          const def = getCategoryDef(val);
                          const nextType: TransactionType =
                            def?.defaultTxType ??
                            (row.amountCents > 0 ? 'Income' : 'Expense');
                          const normalized = normalizeTaxFlagForType(
                            nextType,
                            def?.defaultTaxFlag ?? row.taxFlag,
                            def?.isTaxDeductible ?? row.isTaxDeductible,
                            row.amountCents,
                          );
                          updateRow(row.tempId, {
                            category: val,
                            txType: nextType,
                            taxFlag: normalized.taxFlag,
                            isTaxDeductible: normalized.isTaxDeductible,
                            learnRule: canTypeBeTaxDeductible(nextType),
                            confidenceLevel: 'high',
                            reviewStatus: 'verified',
                            confidenceReason: 'Manually confirmed before posting',
                          });
                        }}
                        aria-label={`Category for ${row.vendorName}`}
                        className="w-[140px] px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {categoryOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-1.5">
                      {!canTypeBeTaxDeductible(row.txType) ? (
                        <span className="text-slate-500 whitespace-nowrap text-[11px]">
                          {row.taxFlag === 'Non-Taxable Inflow'
                            ? 'Non-Taxable Inflow'
                            : row.txType === 'Transfer'
                              ? 'Transfer (Excl.)'
                              : row.txType === 'Refund'
                                ? 'Expense Offset'
                                : row.txType}
                        </span>
                      ) : (
                        <select
                          value={row.taxFlag}
                          onChange={(e) => {
                            const nextFlag = e.target.value as TaxFlag;
                            const normalized = normalizeTaxFlagForType(
                              row.txType,
                              nextFlag,
                              nextFlag !== 'None',
                              row.amountCents,
                            );
                            updateRow(row.tempId, {
                              taxFlag: normalized.taxFlag,
                              isTaxDeductible: normalized.isTaxDeductible,
                              confidenceLevel: 'high',
                              reviewStatus: 'verified',
                            });
                          }}
                          aria-label={`Tax flag for ${row.vendorName}`}
                          className="w-[132px] px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                        >
                          {TAX_FLAGS.map((tf) => (
                            <option key={tf} value={tf}>
                              {tf}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-3 px-1.5">
                      <select
                        value={row.suggestedProjectId ?? ''}
                        disabled={row.txType === 'Transfer'}
                        onChange={(e) => updateRow(row.tempId, { suggestedProjectId: e.target.value || null })}
                        aria-label={`Project for ${row.vendorName}`}
                        className="w-[88px] px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md disabled:opacity-50"
                      >
                        <option value="">General</option>
                        {workspace.projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-1 text-center">
                      <input
                        type="checkbox"
                        checked={row.learnRule}
                        disabled={!canTypeBeTaxDeductible(row.txType)}
                        onChange={(e) => updateRow(row.tempId, { learnRule: e.target.checked })}
                        aria-label={`Learn rule for ${row.vendorName}`}
                      />
                    </td>
                    <td className="py-3 px-1 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRule(null);
                          setPrefillRule({
                            vendorPattern: row.vendorName.toLowerCase(),
                            normalizedVendor: row.vendorName,
                            category: row.category,
                            txType: row.txType,
                            taxFlag: row.taxFlag,
                            isTaxDeductible: row.isTaxDeductible,
                            accountId: accountId || null,
                            projectId: row.suggestedProjectId,
                            direction: row.amountCents < 0 ? 'outflow' : 'inflow',
                          });
                          setShowRuleModal(true);
                        }}
                        aria-label={`Save custom rule for ${row.vendorName}`}
                        title="Create custom rule from this row"
                        className="p-1 text-slate-600 hover:text-sky-700 dark:text-slate-400 dark:hover:text-sky-400 rounded-md border border-slate-200 dark:border-slate-800 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </td>
                    <td
                      className={`py-3 pl-1.5 pr-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                        row.txType === 'Transfer'
                          ? 'text-slate-500'
                          : row.amountCents >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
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

      {/* Custom & Learned Categorization Rules */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Categorization Rules ({workspace.rules.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automate recurring vendors, website hosting, R&amp;D, and transfer matching by keyword, account, and amount.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReapplyRules}
              disabled={reapplyingRules || workspace.transactions.length === 0}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reapplyingRules ? 'animate-spin' : ''}`} />
              {reapplyingRules ? 'Re-Applying...' : 'Re-Apply Rules to Ledger'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingRule(null);
                setPrefillRule(null);
                setShowRuleModal(true);
              }}
              className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Rule
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {workspace.rules.length === 0 ? (
            <div className="px-5 py-8 text-center text-slate-500">
              No categorization rules yet. Create a rule or enable &ldquo;Learn&rdquo; when importing statements.
            </div>
          ) : (
            workspace.rules.map((rule) => {
              const scopeAcc = rule.accountId ? accountsById.get(rule.accountId) : null;
              const ledgerMatches = ruleMatchCounts.get(rule.id) ?? 0;
              return (
                <div key={rule.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {rule.normalizedVendor} → {rule.category}
                      <span className="text-slate-500 font-normal">
                        {' '}
                        · Pattern &ldquo;{rule.vendorPattern}&rdquo; ({rule.matchMode ?? 'contains'})
                      </span>
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      {rule.txType} · Tax Flag: {rule.taxFlag}
                      {scopeAcc ? ` · Account: ${scopeAcc.name}` : ' · All Accounts'}
                      {rule.direction && rule.direction !== 'any' ? ` · ${rule.direction}` : ''}
                      {` · Matches ${ledgerMatches} in ledger`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(rule.id, rule.isActive)}
                      className={`px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                        rule.isActive
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {rule.isActive ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRule(rule);
                        setPrefillRule(null);
                        setShowRuleModal(true);
                      }}
                      aria-label={`Edit rule ${rule.normalizedVendor}`}
                      className="p-1.5 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteRuleId === rule.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule.id)}
                        className="px-2 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Confirm Delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRuleId(rule.id)}
                        aria-label={`Delete rule ${rule.normalizedVendor}`}
                        className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {showAccountModal && (
        <AccountModal
          onClose={() => setShowAccountModal(false)}
          onSaved={async (saved: FinancialAccount) => {
            await onRefresh();
            setAccountId(saved.id);
          }}
        />
      )}

      {showRuleModal && (
        <RuleBuilderModal
          rule={editingRule}
          prefill={prefillRule}
          accounts={workspace.accounts}
          projects={workspace.projects}
          transactions={workspace.transactions}
          onClose={() => {
            setShowRuleModal(false);
            setEditingRule(null);
            setPrefillRule(null);
          }}
          onSaved={onRefresh}
        />
      )}
    </div>
  );
};
