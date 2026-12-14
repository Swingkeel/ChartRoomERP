import React, { useMemo, useState } from 'react';
import { Download, Info } from 'lucide-react';
import { api } from '../lib/api.ts';
import { computeFinancialStatements, formatCurrency } from '../lib/financialEngine.ts';
import type { TaxFlag, WorkspaceSnapshot } from '../shared/types.ts';

interface FinancialsViewProps {
  workspace: WorkspaceSnapshot;
  onRefresh: () => Promise<void>;
  onGoToBankImport: () => void;
}

export const FinancialsView: React.FC<FinancialsViewProps> = ({
  workspace,
  onRefresh,
  onGoToBankImport,
}) => {
  const [activeTab, setActiveTab] = useState<'statements' | 'tax' | 'ledger'>('statements');
  const [flagFilter, setFlagFilter] = useState<'All' | TaxFlag>('All');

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

  const filteredTransactions = useMemo(() => {
    if (flagFilter === 'All') return workspace.transactions;
    return workspace.transactions.filter((t) => t.taxFlag === flagFilter);
  }, [workspace.transactions, flagFilter]);

  const handleExportCpaCsv = () => {
    const header = ['Date', 'Vendor', 'Description', 'Type', 'Category', 'TaxDeductible', 'TaxFlag', 'AmountUSD'];
    const lines = workspace.transactions.map((t) =>
      [
        t.txDate,
        `"${t.vendorName.replace(/"/g, '""')}"`,
        `"${t.rawDescription.replace(/"/g, '""')}"`,
        t.txType,
        `"${t.category}"`,
        t.isTaxDeductible ? 'Yes' : 'No',
        `"${t.taxFlag}"`,
        (t.amountCents / 100).toFixed(2),
      ].join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chartroom_cpa_ledger_2026.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleQuickTaxFlagChange = async (txId: string, category: string, nextFlag: TaxFlag) => {
    await api.updateTransaction(txId, {
      category,
      taxFlag: nextFlag,
      isTaxDeductible: nextFlag !== 'None',
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Financial Dashboard & Tax Readiness
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Plain-English Profit & Loss, Balance Sheet, Cash Flow, and CPA-ready deduction tracking.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportCpaCsv}
            className="px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export CPA CSV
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

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('statements')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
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
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            activeTab === 'tax'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Tax Optimization & CPA Flags
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            activeTab === 'ledger'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Transaction Ledger ({workspace.transactions.length})
        </button>
      </div>

      {activeTab === 'statements' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Profit & Loss */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Profit & Loss</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                What you earned minus parts, R&D prototyping, and overhead.
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Revenue</span>
                <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(statements.pnl.revenueCents)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Materials & COGS</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  -{formatCurrency(statements.pnl.cogsCents)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between font-medium">
                <span className="text-slate-800 dark:text-slate-200">Gross Profit</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(statements.pnl.grossProfitCents)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">R&D Prototyping</span>
                <span className="font-mono tabular-nums">
                  -{formatCurrency(statements.pnl.rdExpensesCents)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Operating Expenses</span>
                <span className="font-mono tabular-nums">
                  -{formatCurrency(statements.pnl.operatingExpensesCents)}
                </span>
              </div>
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
                What the company owns (cash, receivables, lab gear) minus what it owes.
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Cash & Reserves</span>
                <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.cashAndCheckingCents)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Accounts Receivable</span>
                <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.accountsReceivableCents)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Equipment & Tooling</span>
                <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.equipmentAssetsCents)}</span>
              </div>
              <div className="py-2.5 flex justify-between font-medium">
                <span className="text-slate-800 dark:text-slate-200">Total Assets</span>
                <span className="font-mono tabular-nums">{formatCurrency(statements.balanceSheet.totalAssetsCents)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Cards & Open Bills</span>
                <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {formatCurrency(statements.balanceSheet.totalLiabilitiesCents)}
                </span>
              </div>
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
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Cash Flow & Runway</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Actual cash movement including capital equipment purchases.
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
      )}

      {activeTab === 'tax' && (
        <div className="space-y-5">
          <div className="bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 rounded-xl p-4 flex items-start gap-3 text-xs text-sky-900 dark:text-sky-200">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-700 dark:text-sky-400" />
            <p>
              ChartroomERP automatically organizes R&amp;D expenses, Section 179 equipment candidates, travel, and workshop overhead for fast CPA review. This is an organizational ledger summary, not tax or legal advice.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">Total Flagged Deductibles</p>
              <p className="text-xl font-mono tabular-nums font-semibold mt-1.5">
                {formatCurrency(statements.taxSummary.totalDeductibleCents)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500">R&D Activity Qualified</p>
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
              <p className="text-xs text-slate-500">Travel, Vehicle & Home Office</p>
              <p className="text-xl font-mono tabular-nums font-semibold mt-1.5">
                {formatCurrency(
                  statements.taxSummary.travelAndVehicleCents + statements.taxSummary.homeOfficeCents,
                )}
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                CPA Review Breakdown by Tax Classification
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {statements.taxSummary.byFlag.map((item) => (
                <div key={item.flag} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <span className="font-medium text-slate-900 dark:text-slate-100">{item.flag}</span>
                    <span className="text-xs text-slate-500 ml-2">({item.count} transactions)</span>
                  </div>
                  <span className="font-mono tabular-nums font-medium">{formatCurrency(item.amountCents)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <label htmlFor="ledger-flag-filter" className="text-xs text-slate-500">
              Filter by Tax Flag:
            </label>
            <select
              id="ledger-flag-filter"
              value={flagFilter}
              onChange={(e) => setFlagFilter(e.target.value as 'All' | TaxFlag)}
              className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="All">All Classifications</option>
              <option value="R&D Activity">R&D Activity</option>
              <option value="Materials & COGS">Materials & COGS</option>
              <option value="Equipment / Section 179">Equipment / Section 179</option>
              <option value="Travel Expense">Travel Expense</option>
              <option value="Home Office">Home Office</option>
              <option value="Operating Expense">Operating Expense</option>
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3">Vendor</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Tax Flag</th>
                    <th className="py-2.5 px-3">Explainability</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">{tx.txDate}</td>
                      <td className="py-3 px-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{tx.vendorName}</p>
                        <p className="text-slate-500 truncate max-w-[220px]">{tx.rawDescription}</p>
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">{tx.category}</td>
                      <td className="py-3 px-3">
                        {tx.txType === 'Income' ? (
                          <span className="text-slate-400">N/A (Income)</span>
                        ) : (
                          <select
                            value={tx.taxFlag}
                            onChange={(e) =>
                              handleQuickTaxFlagChange(tx.id, tx.category, e.target.value as TaxFlag)
                            }
                            aria-label={`Tax classification for ${tx.vendorName}`}
                            className="px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
                          >
                            <option value="None">None</option>
                            <option value="R&D Activity">R&D Activity</option>
                            <option value="Materials & COGS">Materials & COGS</option>
                            <option value="Equipment / Section 179">Equipment / Section 179</option>
                            <option value="Travel Expense">Travel Expense</option>
                            <option value="Vehicle Expense">Vehicle Expense</option>
                            <option value="Home Office">Home Office</option>
                            <option value="Operating Expense">Operating Expense</option>
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500 max-w-[200px] truncate">{tx.matchReason}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          tx.amountCents >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formatCurrency(tx.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
