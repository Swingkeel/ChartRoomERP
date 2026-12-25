import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Check,
  CreditCard,
  Download,
  Edit3,
  Info,
  Landmark,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { effectiveDeductibleCents, previewRuleMatchCount } from '../lib/bankEngine.ts';
import { computeFinancialStatements, formatCurrency } from '../lib/financialEngine.ts';
import {
  canTypeBeTaxDeductible,
  CORPORATE_CATEGORIES,
  getCategoryDef,
  normalizeTaxFlagForType,
  TAX_FLAGS,
  TAX_FLAG_DESCRIPTIONS,
  TRANSACTION_TYPES,
} from '../lib/taxCategories.ts';
import type {
  CategorizationRule,
  FinancialAccount,
  ReviewStatus,
  TaxFlag,
  Transaction,
  TransactionType,
  WorkspaceSnapshot,
} from '../shared/types.ts';
import { AccountModal } from './AccountModal.tsx';
import { RuleBuilderModal, type RuleDraftPrefill } from './RuleBuilderModal.tsx';

interface FinancialsViewProps {
  workspace: WorkspaceSnapshot;
  onRefresh: () => Promise<void>;
  onGoToBankImport: () => void;
}

type FinancialsTab = 'statements' | 'tax' | 'ledger' | 'rules';

export const FinancialsView: React.FC<FinancialsViewProps> = ({
  workspace,
  onRefresh,
  onGoToBankImport,
}) => {
  const [activeTab, setActiveTab] = useState<FinancialsTab>('statements');
  const [accountFilter, setAccountFilter] = useState<string>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | TransactionType>('All');
  const [flagFilter, setFlagFilter] = useState<'All' | TaxFlag>('All');
  const [reviewFilter, setReviewFilter] = useState<'All' | ReviewStatus>('All');
  const [batchFilter, setBatchFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmDeleteBatchId, setConfirmDeleteBatchId] = useState<string | null>(null);
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<string | null>(null);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);

  const [showResetModal, setShowResetModal] = useState(false);
  const [resetBalances, setResetBalances] = useState(true);
  const [clearRulesOnReset, setClearRulesOnReset] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(null);

  const [showRuleModal, setShowRuleModal] = useState(false);
  const [editingRule, setEditingRule] = useState<CategorizationRule | null>(null);
  const [prefillRule, setPrefillRule] = useState<RuleDraftPrefill | null>(null);

  const statements = useMemo(
    () =>
      computeFinancialStatements(
        workspace.accounts,
        workspace.transactions,
        workspace.invoices,
        workspace.bills,
      ),
    [workspace.accounts, workspace.transactions, workspace.invoices, workspace.bills],
  );

  const accountsById = useMemo(
    () => new Map(workspace.accounts.map((a) => [a.id, a])),
    [workspace.accounts],
  );

  const txCountByAccount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of workspace.transactions) {
      if (tx.accountId) {
        counts.set(tx.accountId, (counts.get(tx.accountId) ?? 0) + 1);
      }
    }
    return counts;
  }, [workspace.transactions]);

  const txById = useMemo(
    () => new Map(workspace.transactions.map((t) => [t.id, t])),
    [workspace.transactions],
  );

  const ruleMatchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rule of workspace.rules) {
      counts.set(rule.id, previewRuleMatchCount(rule, workspace.transactions));
    }
    return counts;
  }, [workspace.rules, workspace.transactions]);

  const categoryOptions = useMemo(() => {
    const set = new Set(CORPORATE_CATEGORIES.map((c) => c.category));
    workspace.rules.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    workspace.transactions.forEach((t) => {
      if (t.category) set.add(t.category);
    });
    return Array.from(set);
  }, [workspace.rules, workspace.transactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workspace.transactions.filter((tx) => {
      if (accountFilter === 'Unassigned' && tx.accountId) return false;
      if (accountFilter !== 'All' && accountFilter !== 'Unassigned' && tx.accountId !== accountFilter) {
        return false;
      }
      if (typeFilter !== 'All' && tx.txType !== typeFilter) return false;
      if (flagFilter !== 'All' && tx.taxFlag !== flagFilter) return false;
      if (reviewFilter !== 'All' && tx.reviewStatus !== reviewFilter) return false;
      if (batchFilter !== 'All' && tx.importId !== batchFilter) return false;
      if (
        q &&
        !tx.vendorName.toLowerCase().includes(q) &&
        !tx.rawDescription.toLowerCase().includes(q) &&
        !tx.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [workspace.transactions, accountFilter, typeFilter, flagFilter, reviewFilter, batchFilter, searchQuery]);

  const handleExportCpaCsv = () => {
    const header = [
      'Date',
      'Account',
      'Vendor',
      'Description',
      'Type',
      'Category',
      'TaxDeductible',
      'TaxFlag',
      'TransferPairID',
      'AmountUSD',
      'DeductibleUSD',
    ];
    const lines = workspace.transactions.map((t) => {
      const acc = t.accountId ? accountsById.get(t.accountId) : undefined;
      const accLabel = acc ? `${acc.name}${acc.last4 ? ` (${acc.last4})` : ''}` : 'Unassigned';
      const dedCents = effectiveDeductibleCents(t);
      return [
        t.txDate,
        `"${accLabel.replace(/"/g, '""')}"`,
        `"${t.vendorName.replace(/"/g, '""')}"`,
        `"${t.rawDescription.replace(/"/g, '""')}"`,
        t.txType,
        `"${t.category.replace(/"/g, '""')}"`,
        t.isTaxDeductible ? 'Yes' : 'No',
        `"${t.taxFlag}"`,
        t.transferPairId ?? '',
        (t.amountCents / 100).toFixed(2),
        (dedCents / 100).toFixed(2),
      ].join(',');
    });
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chartroom_cpa_ledger.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCpaWorkbook = async () => {
    setBusyAction(true);
    setError(null);
    try {
      const { downloadCpaWorkbook } = await import('../lib/cpaExport.ts');
      downloadCpaWorkbook(
        workspace.accounts,
        workspace.transactions,
        statements,
        workspace.workspaceSettings.companyName,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate CPA Excel workbook.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleInlineCategoryChange = async (tx: Transaction, nextCategory: string) => {
    setError(null);
    const def = getCategoryDef(nextCategory);
    const nextType: TransactionType =
      def?.defaultTxType ?? (tx.amountCents > 0 ? 'Income' : 'Expense');
    const normalized = normalizeTaxFlagForType(
      nextType,
      def?.defaultTaxFlag ?? tx.taxFlag,
      def?.isTaxDeductible ?? tx.isTaxDeductible,
      tx.amountCents,
    );
    try {
      await api.updateTransaction(tx.id, {
        category: nextCategory,
        txType: nextType,
        taxFlag: normalized.taxFlag,
        isTaxDeductible: normalized.isTaxDeductible,
        confidenceLevel: 'high',
        reviewStatus: 'verified',
        confidenceReason: 'Manually confirmed in ledger',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update transaction category.');
    }
  };

  const handleInlineTypeChange = async (tx: Transaction, nextType: TransactionType) => {
    setError(null);
    const normalized = normalizeTaxFlagForType(
      nextType,
      tx.taxFlag,
      tx.isTaxDeductible,
      tx.amountCents,
    );
    try {
      await api.updateTransaction(tx.id, {
        category: tx.category,
        txType: nextType,
        taxFlag: normalized.taxFlag,
        isTaxDeductible: normalized.isTaxDeductible,
        confidenceLevel: 'high',
        reviewStatus: 'verified',
        confidenceReason: 'Transaction type manually reviewed',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update transaction type.');
    }
  };

  const handleQuickTaxFlagChange = async (tx: Transaction, nextFlag: TaxFlag) => {
    setError(null);
    const normalized = normalizeTaxFlagForType(
      tx.txType,
      nextFlag,
      nextFlag !== 'None',
      tx.amountCents,
    );
    try {
      await api.updateTransaction(tx.id, {
        category: tx.category,
        txType: tx.txType,
        taxFlag: normalized.taxFlag,
        isTaxDeductible: normalized.isTaxDeductible,
        confidenceLevel: 'high',
        reviewStatus: 'verified',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update tax classification.');
    }
  };

  const handleVerifyTransaction = async (tx: Transaction) => {
    setError(null);
    try {
      await api.updateTransaction(tx.id, {
        category: tx.category,
        txType: tx.txType,
        taxFlag: tx.taxFlag,
        isTaxDeductible: tx.isTaxDeductible,
        confidenceLevel: 'high',
        reviewStatus: 'verified',
        confidenceReason: 'Verified by reviewer',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark transaction as verified.');
    }
  };

  const handleDeleteSingleTx = async (txId: string) => {
    setBusyAction(true);
    setError(null);
    try {
      await api.deleteTransaction(txId);
      setConfirmDeleteTxId(null);
      setSelectedTxIds((prev) => prev.filter((id) => id !== txId));
      setFeedback('Deleted transaction and adjusted account balance.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete transaction.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedTxIds.length === 0) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await api.deleteTransactionsBulk(selectedTxIds);
      setSelectedTxIds([]);
      setConfirmBulkDelete(false);
      setFeedback(`Deleted ${res.deletedCount} selected transactions and updated account balances.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete selected transactions.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteBatch = async (importId: string) => {
    setBusyAction(true);
    setError(null);
    try {
      const res = await api.deleteBankImportBatch(importId);
      setConfirmDeleteBatchId(null);
      setBatchFilter('All');
      setFeedback(`Removed import batch (${res.deletedCount} transactions deleted).`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete import batch.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetLedger = async () => {
    setBusyAction(true);
    setError(null);
    try {
      const res = await api.resetTransactions({
        resetAccountBalances: resetBalances,
        clearRules: clearRulesOnReset,
      });
      setShowResetModal(false);
      setSelectedTxIds([]);
      setFeedback(
        `Ledger reset complete: deleted ${res.deletedCount} transactions${resetBalances ? ' and zeroed account balances' : ''}.`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset ledger.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteAccount = async (accId: string) => {
    setBusyAction(true);
    setError(null);
    try {
      await api.deleteAccount(accId);
      setConfirmDeleteAccountId(null);
      if (accountFilter === accId) setAccountFilter('All');
      setFeedback('Deleted financial account.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete financial account.');
      setConfirmDeleteAccountId(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handleReapplyRules = async () => {
    setBusyAction(true);
    setError(null);
    try {
      const res = await api.applyRulesToLedger();
      setFeedback(
        `Applied active categorization rules across ledger (${res.updatedCount} transactions updated).`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to re-apply rules.');
    } finally {
      setBusyAction(false);
    }
  };

  const allVisibleSelected =
    filteredTransactions.length > 0 &&
    filteredTransactions.every((t) => selectedTxIds.includes(t.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Financial Dashboard &amp; Tax Readiness
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Multi-account Profit &amp; Loss, Balance Sheet, Cash Flow, CPA deduction optimization, and clean ledger controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportCpaCsv}
            className="px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export CPA CSV
          </button>
          <button
            type="button"
            onClick={handleExportCpaWorkbook}
            className="px-3.5 py-2 text-sm font-medium text-sky-700 dark:text-sky-300 bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export CPA Workbook (.xlsx)
          </button>
          <button
            type="button"
            onClick={onGoToBankImport}
            className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Import Transactions
          </button>
        </div>
      </div>

      {/* Connected Financial Accounts Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Financial Accounts ({workspace.accounts.length})
            </h2>
            <p className="text-xs text-slate-500">
              Separate balances for Checking, Savings, and Credit Cards with automatic transfer linking.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingAccount(null);
              setShowAccountModal(true);
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Account
          </button>
        </div>

        {workspace.accounts.length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-500 text-center">
            No accounts created yet. Add your Checking and Credit Card accounts to separate statement imports.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800">
            {workspace.accounts.map((acc) => {
              const txCount = txCountByAccount.get(acc.id) ?? 0;
              const isCard = acc.accountType === 'Credit Card' || acc.accountType === 'Liability';
              return (
                <div key={acc.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100">
                      {isCard ? (
                        <CreditCard className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      ) : acc.accountType === 'Asset' ? (
                        <Building2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      ) : (
                        <Landmark className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span className="truncate">{acc.name}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {acc.institution} · {acc.accountType}
                      {acc.last4 ? ` ····${acc.last4}` : ''} · {txCount} txns
                    </p>
                    <p
                      className={`text-base font-mono tabular-nums font-semibold mt-1.5 ${
                        acc.balanceCents < 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatCurrency(acc.balanceCents)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccount(acc);
                        setShowAccountModal(true);
                      }}
                      aria-label={`Edit account ${acc.name}`}
                      className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md border border-slate-200 dark:border-slate-800 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteAccountId === acc.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteAccount(acc.id)}
                        disabled={busyAction}
                        className="px-2 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
                      >
                        Delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAccountId(acc.id)}
                        aria-label={`Delete account ${acc.name}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md border border-slate-200 dark:border-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="text-red-700 dark:text-red-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notice"
            className="text-emerald-800 dark:text-emerald-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('statements')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'statements'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Financial Statements
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tax')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'tax'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Tax Optimization &amp; CPA Flags
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'ledger'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Transaction Ledger ({workspace.transactions.length})
          {statements.taxSummary.needsReviewCount > 0 && (
            <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              {statements.taxSummary.needsReviewCount} review
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rules')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'rules'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Categorization Rules ({workspace.rules.length})
        </button>
      </div>

      {activeTab === 'statements' && (
        <div className="space-y-4">
          {statements.taxSummary.needsReviewCount > 0 && (
            <div className="px-4 py-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                <span>
                  <strong>{statements.taxSummary.needsReviewCount}</strong> transaction
                  {statements.taxSummary.needsReviewCount === 1 ? '' : 's'} need review (including ambiguous deposits that may be owner funding or loans rather than taxable income).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReviewFilter('needs_review');
                  setActiveTab('ledger');
                }}
                className="px-3 py-1 font-medium bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                Review Queue ({statements.taxSummary.needsReviewCount})
              </button>
            </div>
          )}

          {(statements.pnl.transfersExcludedCount > 0 || statements.pnl.nonTaxableInflowsCount > 0) && (
            <div className="px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
              <ArrowLeftRight className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>
                {statements.pnl.transfersExcludedCount > 0 && (
                  <>
                    <strong>{statements.pnl.transfersExcludedCount}</strong> internal transfer{' '}
                    {statements.pnl.transfersExcludedCount === 1 ? 'entry' : 'entries'} (
                    <span className="font-mono tabular-nums">{formatCurrency(statements.pnl.transfersExcludedCents)}</span>) excluded from expenses.{' '}
                  </>
                )}
                {statements.pnl.nonTaxableInflowsCount > 0 && (
                  <>
                    <strong>{statements.pnl.nonTaxableInflowsCount}</strong> non-taxable inflow{' '}
                    {statements.pnl.nonTaxableInflowsCount === 1 ? 'entry' : 'entries'} (
                    <span className="font-mono tabular-nums">{formatCurrency(statements.pnl.nonTaxableInflowsCents)}</span> owner funding/loans/non-taxable income/tax refunds) excluded from revenue.
                  </>
                )}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Profit & Loss */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Profit &amp; Loss</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Revenue minus direct COGS, R&amp;D, digital infrastructure, marketing, and overhead.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Revenue</span>
                  <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(statements.pnl.revenueCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Materials &amp; COGS</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    -{formatCurrency(statements.pnl.cogsCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between font-medium">
                  <span className="text-slate-800 dark:text-slate-200">Gross Profit</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(statements.pnl.grossProfitCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">R&amp;D (§41 Prototyping)</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.pnl.rdExpensesCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Website, Cloud &amp; SaaS</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.pnl.websiteAndSoftwareCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Advertising &amp; Marketing</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.pnl.marketingExpensesCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Payroll &amp; 1099 Contractors</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.pnl.payrollAndContractorCents)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Facilities, Travel &amp; Overhead</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.pnl.facilitiesAndOverheadCents)}
                  </span>
                </div>
                {statements.pnl.loanInterestCents > 0 && (
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Business Loan Interest</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(statements.pnl.loanInterestCents)}
                    </span>
                  </div>
                )}
                {statements.pnl.refundOffsetsCents > 0 && (
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Vendor Refund Offsets</span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      +{formatCurrency(statements.pnl.refundOffsetsCents)}
                    </span>
                  </div>
                )}
                {statements.pnl.nonDeductibleTaxesCents > 0 && (
                  <div className="py-2 flex justify-between text-xs text-slate-500">
                    <span>Tax Payments (Non-Deductible)</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(statements.pnl.nonDeductibleTaxesCents)}
                    </span>
                  </div>
                )}
                <div className="pt-3 flex justify-between text-base font-semibold">
                  <span className="text-slate-900 dark:text-slate-100">Net Income</span>
                  <span
                    className={`font-mono tabular-nums ${
                      statements.pnl.netIncomeCents >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {formatCurrency(statements.pnl.netIncomeCents)}
                  </span>
                </div>
              </div>
            </section>

            {/* Balance Sheet */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Balance Sheet</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cash &amp; checking balances, receivables, and equipment minus card, loan &amp; vendor liabilities.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Cash &amp; Reserves</span>
                  <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.cashAndCheckingCents)}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Accounts Receivable</span>
                  <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.accountsReceivableCents)}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Equipment &amp; Tooling</span>
                  <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.equipmentAssetsCents)}</span>
                </div>
                <div className="py-2.5 flex justify-between font-medium">
                  <span className="text-slate-800 dark:text-slate-200">Total Assets</span>
                  <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.totalAssetsCents)}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Cards, Loans &amp; Open Bills</span>
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {formatCurrency(statements.balanceSheet.totalLiabilitiesCents)}
                  </span>
                </div>
                {statements.balanceSheet.loansPayableCents > 0 && (
                  <div className="py-1.5 pl-3 flex justify-between text-xs text-slate-500">
                    <span>Loans Payable (Owner / Bank / SBA)</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(statements.balanceSheet.loansPayableCents)}
                    </span>
                  </div>
                )}
                {statements.balanceSheet.ownerContributionsCents > 0 && (
                  <div className="py-1.5 pl-3 flex justify-between text-xs text-slate-500">
                    <span>Owner Contributions (Non-Taxable)</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(statements.balanceSheet.ownerContributionsCents)}
                    </span>
                  </div>
                )}
                {statements.balanceSheet.ownerDrawsCents > 0 && (
                  <div className="py-1.5 pl-3 flex justify-between text-xs text-slate-500">
                    <span>Owner Draws / Distributions</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(statements.balanceSheet.ownerDrawsCents)}
                    </span>
                  </div>
                )}
                <div className="pt-3 flex justify-between text-base font-semibold">
                  <span className="text-slate-900 dark:text-slate-100">Owner&apos;s Equity</span>
                  <span className="font-mono tabular-nums text-sky-700 dark:text-sky-400">
                    {formatCurrency(statements.balanceSheet.ownerEquityCents)}
                  </span>
                </div>
              </div>
            </section>

            {/* Cash Flow & Runway */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Cash Flow &amp; Runway</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Operating inflows vs. expenses &amp; CapEx plus owner/loan financing.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Operating Inflow</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(statements.cashFlow.operatingInflowCents)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Operating Outflow</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.cashFlow.operatingOutflowCents)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Equipment CapEx</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(statements.cashFlow.equipmentPurchasesCents)}
                  </span>
                </div>
                {statements.cashFlow.financingCashFlowCents !== 0 && (
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Financing (Equity &amp; Loans)</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(statements.cashFlow.financingCashFlowCents)}
                    </span>
                  </div>
                )}
                <div className="py-2.5 flex justify-between font-medium">
                  <span className="text-slate-800 dark:text-slate-200">Net Cash Flow</span>
                  <span className="font-mono tabular-nums">{formatCurrency(statements.cashFlow.netCashFlowCents)}</span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Avg Monthly Spend</span>
                  <span className="font-mono tabular-nums">{formatCurrency(statements.cashFlow.monthlyBurnCents)}</span>
                </div>
                <div className="pt-3 flex justify-between text-base font-semibold">
                  <span className="text-slate-900 dark:text-slate-100">Cash Runway</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {statements.cashFlow.runwayMonths === null
                      ? 'Cashflow Positive'
                      : `${statements.cashFlow.runwayMonths} months`}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'tax' && (
        <div className="space-y-5">
          <div className="bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 rounded-xl p-4 flex items-start gap-3 text-xs text-sky-900 dark:text-sky-200">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-700 dark:text-sky-400" />
            <p>
              ChartroomERP classifies expenses into CPA-aligned buckets—including Website &amp; Cloud Hosting, Software &amp; SaaS, IRC §41 R&amp;D, Section 179 Equipment, 1099 Contractors, and 50%-weighted Business Meals—while excluding inter-account card payments. Consult your CPA before filing.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">Total Estimated Deductibles</p>
              <p className="text-xl font-mono tabular-nums font-semibold mt-1.5">
                {formatCurrency(statements.taxSummary.totalDeductibleCents)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">Website, Cloud &amp; SaaS</p>
              <p className="text-xl font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400 mt-1.5">
                {formatCurrency(statements.taxSummary.websiteAndCloudCents)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">R&amp;D Activity (§41 Candidate)</p>
              <p className="text-xl font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400 mt-1.5">
                {formatCurrency(statements.taxSummary.rdQualifiedCents)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">Equipment / Section 179</p>
              <p className="text-xl font-mono tabular-nums font-semibold mt-1.5">
                {formatCurrency(statements.taxSummary.section179EquipmentCents)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">1099 Contractor Spend</p>
              <p className="text-xl font-mono tabular-nums font-semibold mt-1.5">
                {formatCurrency(statements.taxSummary.contractLabor1099Cents)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">Business Meals (50% Deductible)</p>
              <p className="text-xl font-mono tabular-nums font-semibold mt-1.5">
                {formatCurrency(statements.taxSummary.mealsDeductibleCents)}
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <p className="text-slate-500">Owner Contributions (Non-Taxable)</p>
              <p className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {formatCurrency(statements.taxSummary.nonTaxableEquityCents)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Loan Proceeds (Liability)</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCurrency(statements.taxSummary.nonTaxableLoansCents)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Non-Deductible Taxes &amp; Draws</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCurrency(statements.taxSummary.nonDeductibleTaxesCents + statements.taxSummary.ownerDrawsCents)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Vendor Refund Offsets</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCurrency(statements.taxSummary.refundOffsetsCents)}
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                CPA Review Breakdown by Tax Classification
              </h2>
            </div>
            {statements.taxSummary.byFlag.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                No deductible transactions categorized yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                      <th className="py-2.5 px-5">Tax Classification</th>
                      <th className="py-2.5 px-3">Tax Treatment Hint</th>
                      <th className="py-2.5 px-3 text-right">Count</th>
                      <th className="py-2.5 px-3 text-right">Gross Spend</th>
                      <th className="py-2.5 px-5 text-right">Deductible Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {statements.taxSummary.byFlag.map((item) => (
                      <tr key={item.flag}>
                        <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                          {item.flag}
                        </td>
                        <td className="py-3 px-3 text-slate-500">
                          {TAX_FLAG_DESCRIPTIONS[item.flag] ?? ''}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{item.count}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatCurrency(item.amountCents)}
                        </td>
                        <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatCurrency(item.deductibleCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'ledger' && (
        <div className="space-y-4">
          {/* Filters & Cleanup Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <select
                aria-label="Filter by account"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="All">All Accounts</option>
                {workspace.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                    {acc.last4 ? ` ····${acc.last4}` : ''}
                  </option>
                ))}
                <option value="Unassigned">Unassigned Account</option>
              </select>

              <select
                aria-label="Filter by type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'All' | TransactionType)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="All">All Types</option>
                {TRANSACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by review status"
                value={reviewFilter}
                onChange={(e) => setReviewFilter(e.target.value as 'All' | ReviewStatus)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="All">All Review Statuses</option>
                <option value="needs_review">
                  Needs Review ({statements.taxSummary.needsReviewCount})
                </option>
                <option value="ok">Verify ({statements.taxSummary.verifyCount})</option>
                <option value="verified">Verified</option>
              </select>

              <select
                aria-label="Filter by tax flag"
                value={flagFilter}
                onChange={(e) => setFlagFilter(e.target.value as 'All' | TaxFlag)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="All">All Tax Flags</option>
                {TAX_FLAGS.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by import batch"
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="All">All Import Batches</option>
                {workspace.bankImports.map((imp) => (
                  <option key={imp.id} value={imp.id}>
                    {imp.fileName} ({imp.rowCount})
                  </option>
                ))}
              </select>

              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search vendor or memo..."
                aria-label="Search ledger transactions"
                className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg min-w-[180px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedTxIds.length > 0 && (
                confirmBulkDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleBulkDelete}
                      disabled={busyAction}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                    >
                      Confirm Delete ({selectedTxIds.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(false)}
                      className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(true)}
                    className="px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Selected ({selectedTxIds.length})
                  </button>
                )
              )}

              <button
                type="button"
                onClick={() => setShowResetModal(true)}
                disabled={workspace.transactions.length === 0}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Test Ledger
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                    <th className="py-2.5 pl-3 pr-1 w-7">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedTxIds(filteredTransactions.map((t) => t.id));
                          } else {
                            setSelectedTxIds([]);
                          }
                        }}
                        aria-label="Select all visible transactions"
                      />
                    </th>
                    <th className="py-2.5 px-1.5 whitespace-nowrap">Date</th>
                    <th className="py-2.5 px-1.5">Account</th>
                    <th className="py-2.5 px-1.5">Vendor &amp; Description</th>
                    <th className="py-2.5 px-1.5">Type</th>
                    <th className="py-2.5 px-1.5">Category</th>
                    <th className="py-2.5 px-1.5">Tax Flag</th>
                    <th className="py-2.5 px-1.5 text-right whitespace-nowrap">Amount</th>
                    <th className="py-2.5 pl-1.5 pr-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 px-4 text-center text-slate-500">
                        No transactions match your current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTransactions.map((tx) => {
                      const acc = tx.accountId ? accountsById.get(tx.accountId) : undefined;
                      const partner = tx.transferPairId ? txById.get(tx.transferPairId) : undefined;
                      const partnerAcc = partner?.accountId ? accountsById.get(partner.accountId) : undefined;

                      return (
                        <tr key={tx.id} className={tx.txType === 'Transfer' ? 'bg-slate-50/50 dark:bg-slate-950/30' : ''}>
                          <td className="py-3 pl-3 pr-1">
                            <input
                              type="checkbox"
                              checked={selectedTxIds.includes(tx.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedTxIds((prev) => [...prev, tx.id]);
                                } else {
                                  setSelectedTxIds((prev) => prev.filter((id) => id !== tx.id));
                                }
                              }}
                              aria-label={`Select transaction ${tx.vendorName}`}
                            />
                          </td>
                          <td className="py-3 px-1.5 font-mono tabular-nums whitespace-nowrap">{tx.txDate}</td>
                          <td className="py-3 px-1.5 max-w-[108px] truncate text-slate-700 dark:text-slate-300" title={acc ? `${acc.name}${acc.last4 ? ` ····${acc.last4}` : ''}` : 'Unassigned'}>
                            {acc ? (
                              <span>
                                {acc.name}
                                {acc.last4 ? ` ····${acc.last4}` : ''}
                              </span>
                            ) : (
                              <span className="text-slate-400">Unassigned</span>
                            )}
                          </td>
                          <td className="py-3 px-1.5 max-w-[185px]">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{tx.vendorName}</p>
                            <p className="text-slate-500 truncate">{tx.rawDescription}</p>
                            {tx.txType === 'Transfer' ? (
                              <p className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1 mt-0.5 truncate">
                                <ArrowLeftRight className="w-3 h-3 shrink-0" />
                                <span className="truncate">
                                  {partner && partnerAcc
                                    ? `Linked with ${partnerAcc.name}`
                                    : 'Transfer · excluded'}
                                </span>
                              </p>
                            ) : (
                              <div className="mt-0.5 flex items-center gap-1 min-w-0">
                                <span
                                  title={tx.confidenceReason || tx.matchReason}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                                    tx.reviewStatus === 'needs_review'
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                      : tx.reviewStatus === 'verified'
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                        : 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                                  }`}
                                >
                                  {tx.reviewStatus === 'needs_review'
                                    ? 'Needs Review'
                                    : tx.reviewStatus === 'verified'
                                      ? 'Verified'
                                      : 'Verify'}
                                </span>
                                {tx.confidenceReason && (
                                  <span className="text-[11px] text-slate-500 truncate" title={tx.confidenceReason}>
                                    {tx.confidenceReason}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-1.5">
                            <select
                              value={tx.txType}
                              onChange={(e) => handleInlineTypeChange(tx, e.target.value as TransactionType)}
                              aria-label={`Type for ${tx.vendorName}`}
                              className="w-[82px] px-1.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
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
                              value={categoryOptions.includes(tx.category) ? tx.category : 'General Operating'}
                              onChange={(e) => handleInlineCategoryChange(tx, e.target.value)}
                              aria-label={`Category for ${tx.vendorName}`}
                              className="w-[140px] px-1.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
                            >
                              {categoryOptions.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 px-1.5">
                            {!canTypeBeTaxDeductible(tx.txType) ? (
                              <span className="text-slate-500 whitespace-nowrap text-[11px]">
                                {tx.taxFlag === 'Non-Taxable Inflow'
                                  ? 'Non-Taxable Inflow'
                                  : tx.txType === 'Transfer'
                                    ? 'Transfer (Excl.)'
                                    : tx.txType === 'Refund'
                                      ? 'Expense Offset'
                                      : tx.txType}
                              </span>
                            ) : (
                              <select
                                value={tx.taxFlag}
                                onChange={(e) => handleQuickTaxFlagChange(tx, e.target.value as TaxFlag)}
                                aria-label={`Tax classification for ${tx.vendorName}`}
                                className="w-[126px] px-1.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
                              >
                                {TAX_FLAGS.map((tf) => (
                                  <option key={tf} value={tf}>
                                    {tf}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td
                            className={`py-3 px-1.5 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                              tx.txType === 'Transfer'
                                ? 'text-slate-500'
                                : tx.amountCents >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {formatCurrency(tx.amountCents)}
                          </td>
                          <td className="py-3 pl-1.5 pr-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {tx.reviewStatus !== 'verified' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyTransaction(tx)}
                                  aria-label={`Verify ${tx.vendorName}`}
                                  title="Mark transaction as verified"
                                  className="p-1 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-md cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRule(null);
                                  setPrefillRule({
                                    vendorPattern: tx.vendorName.toLowerCase(),
                                    normalizedVendor: tx.vendorName,
                                    category: tx.category,
                                    txType: tx.txType,
                                    taxFlag: tx.taxFlag,
                                    isTaxDeductible: tx.isTaxDeductible,
                                    accountId: tx.accountId ?? null,
                                    projectId: tx.projectId ?? null,
                                    direction: tx.amountCents < 0 ? 'outflow' : 'inflow',
                                  });
                                  setShowRuleModal(true);
                                }}
                                aria-label={`Create rule from ${tx.vendorName}`}
                                title="Create rule from this transaction"
                                className="p-1 text-slate-500 hover:text-sky-700 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeleteTxId === tx.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSingleTx(tx.id)}
                                  disabled={busyAction}
                                  className="px-2 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTxId(tx.id)}
                                  aria-label={`Delete transaction ${tx.vendorName}`}
                                  className="p-1 text-slate-400 hover:text-red-600 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Import Batches Manager */}
          {workspace.bankImports.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Import Batches ({workspace.bankImports.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Delete an entire uploaded statement batch to cleanly reverse its posted rows and balance impact.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {workspace.bankImports.map((batch) => {
                  const acc = batch.accountId ? accountsById.get(batch.accountId) : undefined;
                  return (
                    <div key={batch.id} className="px-5 py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-slate-100">{batch.fileName}</p>
                        <p className="text-slate-500 mt-0.5">
                          {acc ? `${acc.name}${acc.last4 ? ` ····${acc.last4}` : ''}` : batch.sourceAccount} ·{' '}
                          {batch.rowCount} rows · Imported {batch.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setBatchFilter(batch.id)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-md cursor-pointer"
                        >
                          Filter Rows
                        </button>
                        {confirmDeleteBatchId === batch.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteBatch(batch.id)}
                            disabled={busyAction}
                            className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
                          >
                            Confirm Delete Batch
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBatchId(batch.id)}
                            className="px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 rounded-md cursor-pointer"
                          >
                            Delete Batch
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === 'rules' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Custom &amp; Learned Categorization Rules ({workspace.rules.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Create, edit, prioritize, and re-apply vendor, keyword, account, and amount-range rules across your ledger.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleReapplyRules}
                disabled={busyAction || workspace.transactions.length === 0}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction ? 'animate-spin' : ''}`} />
                Re-Apply Rules to Ledger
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
                No categorization rules defined yet.
              </div>
            ) : (
              workspace.rules.map((rule) => {
                const scopeAcc = rule.accountId ? accountsById.get(rule.accountId) : null;
                const matchCount = ruleMatchCounts.get(rule.id) ?? 0;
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
                        {` · Priority ${rule.priority ?? 50} · Matches ${matchCount} in ledger`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await api.toggleRule(rule.id, !rule.isActive);
                            await onRefresh();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to update rule.');
                          }
                        }}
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
                          onClick={async () => {
                            setError(null);
                            try {
                              await api.deleteRule(rule.id);
                              setConfirmDeleteRuleId(null);
                              await onRefresh();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Unable to delete rule.');
                            }
                          }}
                          className="px-2 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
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
      )}

      {/* Reset Test Ledger Modal */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-ledger-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 id="reset-ledger-title" className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Reset Transaction Ledger
              </h2>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                aria-label="Close reset dialog"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-700 dark:text-slate-300">
              <p>
                This permanently deletes all <strong>{workspace.transactions.length}</strong> posted transactions and{' '}
                <strong>{workspace.bankImports.length}</strong> import batches so you can start with a clean ledger. Projects, CRM records, and documents are preserved.
              </p>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetBalances}
                  onChange={(e) => setResetBalances(e.target.checked)}
                />
                <span>Also reset all financial account balances to $0.00</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearRulesOnReset}
                  onChange={(e) => setClearRulesOnReset(e.target.checked)}
                />
                <span>Also delete all learned &amp; custom categorization rules</span>
              </label>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  className="px-3.5 py-2 font-medium border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleResetLedger}
                  disabled={busyAction}
                  className="px-4 py-2 font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {busyAction ? 'Resetting...' : 'Reset Ledger Clean'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAccountModal && (
        <AccountModal
          account={editingAccount}
          onClose={() => {
            setShowAccountModal(false);
            setEditingAccount(null);
          }}
          onSaved={async () => {
            await onRefresh();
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
