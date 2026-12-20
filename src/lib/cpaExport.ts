import * as XLSX from 'xlsx';
import { effectiveDeductibleCents } from './bankEngine.ts';
import { TAX_FLAG_DESCRIPTIONS } from './taxCategories.ts';
import type { FinancialAccount, FinancialStatements, Transaction } from '../shared/types.ts';

function toDollars(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function buildCpaWorkbook(
  accounts: FinancialAccount[],
  transactions: Transaction[],
  statements: FinancialStatements,
  companyName = 'ChartroomERP',
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const accountsById = new Map(accounts.map((a) => [a.id, a]));

  // Tab 1: P&L Summary
  const pnlRows = [
    [`${companyName} — Profit & Loss Summary`, ''],
    ['Generated', new Date().toISOString().slice(0, 10)],
    ['', ''],
    ['Line Item', 'Amount (USD)'],
    ['Gross Taxable Revenue', toDollars(statements.pnl.revenueCents)],
    ['Cost of Goods Sold (Materials & COGS)', toDollars(-statements.pnl.cogsCents)],
    ['Gross Profit', toDollars(statements.pnl.grossProfitCents)],
    ['Operating Expenses (Net of Vendor Refunds)', toDollars(-statements.pnl.operatingExpensesCents)],
    ['  Website, Cloud & SaaS', toDollars(-statements.pnl.websiteAndSoftwareCents)],
    ['  Advertising & Marketing', toDollars(-statements.pnl.marketingExpensesCents)],
    ['  Payroll & 1099 Contractors', toDollars(-statements.pnl.payrollAndContractorCents)],
    ['  Business Loan Interest', toDollars(-statements.pnl.loanInterestCents)],
    ['  Facilities & Overhead', toDollars(-statements.pnl.facilitiesAndOverheadCents)],
    ['  Vendor Refund Offsets Applied', toDollars(statements.pnl.refundOffsetsCents)],
    ['R&D Activity (§41 Candidate)', toDollars(-statements.pnl.rdExpensesCents)],
    ['Non-Deductible Tax Payments', toDollars(-statements.pnl.nonDeductibleTaxesCents)],
    ['Net Income (After Tax Payments)', toDollars(statements.pnl.netIncomeCents)],
    ['', ''],
    ['Balance Sheet Snapshot', 'Amount (USD)'],
    ['Total Assets', toDollars(statements.balanceSheet.totalAssetsCents)],
    ['Total Liabilities (Cards + Payables + Loans)', toDollars(statements.balanceSheet.totalLiabilitiesCents)],
    ['Owner Contributions (Non-Taxable Equity)', toDollars(statements.balanceSheet.ownerContributionsCents)],
    ['Owner Draws / Distributions', toDollars(-statements.balanceSheet.ownerDrawsCents)],
    ['Loans Payable', toDollars(statements.balanceSheet.loansPayableCents)],
    ['Owner Equity', toDollars(statements.balanceSheet.ownerEquityCents)],
    ['', ''],
    ['Review Status Check', 'Count'],
    ['Needs Review Items', statements.taxSummary.needsReviewCount],
    ['Verify Suggestion Items', statements.taxSummary.verifyCount],
  ];
  const pnlSheet = XLSX.utils.aoa_to_sheet(pnlRows);
  pnlSheet['!cols'] = [{ wch: 44 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, pnlSheet, 'P&L Summary');

  // Tab 2: Tax Deductions
  const taxHeader = ['Tax Classification', 'Treatment Hint', 'Transaction Count', 'Gross Spend (USD)', 'Estimated Deductible (USD)'];
  const taxRows = [
    taxHeader,
    ...statements.taxSummary.byFlag.map((item) => [
      item.flag,
      TAX_FLAG_DESCRIPTIONS[item.flag] ?? '',
      item.count,
      toDollars(item.amountCents),
      toDollars(item.deductibleCents),
    ]),
    ['', '', '', '', ''],
    ['Total Estimated Deductibles', '', statements.taxSummary.flaggedCount, '', toDollars(statements.taxSummary.totalDeductibleCents)],
  ];
  const taxSheet = XLSX.utils.aoa_to_sheet(taxRows);
  taxSheet['!cols'] = [{ wch: 28 }, { wch: 52 }, { wch: 16 }, { wch: 18 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, taxSheet, 'Tax Deductions');

  // Tab 3: Non-Taxable & Owner Funds (Owner Funding, Loans, Transfers, Refunds, Tax Payments)
  const nonTaxableTxs = transactions.filter(
    (t) =>
      t.txType === 'Equity' ||
      t.txType === 'Liability' ||
      t.txType === 'Transfer' ||
      t.txType === 'Refund' ||
      t.taxFlag === 'Non-Deductible Tax Payment' ||
      t.taxFlag === 'Non-Taxable Inflow',
  );
  const nonTaxRows = [
    ['Date', 'Account', 'Type', 'Category', 'Vendor / Description', 'Tax Treatment', 'Review Status', 'Amount (USD)'],
    ...nonTaxableTxs.map((t) => {
      const acc = t.accountId ? accountsById.get(t.accountId) : undefined;
      return [
        t.txDate,
        acc ? `${acc.name}${acc.last4 ? ` (${acc.last4})` : ''}` : 'Unassigned',
        t.txType,
        t.category,
        `${t.vendorName} — ${t.rawDescription}`,
        t.taxFlag,
        t.reviewStatus ?? 'ok',
        toDollars(t.amountCents),
      ];
    }),
  ];
  const nonTaxSheet = XLSX.utils.aoa_to_sheet(nonTaxRows);
  nonTaxSheet['!cols'] = [
    { wch: 12 },
    { wch: 26 },
    { wch: 12 },
    { wch: 32 },
    { wch: 44 },
    { wch: 24 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, nonTaxSheet, 'Non-Taxable & Owner Funds');

  // Tab 4: Full Ledger
  const ledgerRows = [
    [
      'Date',
      'Account',
      'Vendor',
      'Description',
      'Type',
      'Category',
      'Tax Deductible',
      'Tax Flag',
      'Review Status',
      'Confidence',
      'Alert / Note',
      'Transfer Pair ID',
      'Amount (USD)',
      'Deductible (USD)',
    ],
    ...transactions.map((t) => {
      const acc = t.accountId ? accountsById.get(t.accountId) : undefined;
      return [
        t.txDate,
        acc ? `${acc.name}${acc.last4 ? ` (${acc.last4})` : ''}` : 'Unassigned',
        t.vendorName,
        t.rawDescription,
        t.txType,
        t.category,
        t.isTaxDeductible ? 'Yes' : 'No',
        t.taxFlag,
        t.reviewStatus ?? 'ok',
        t.confidenceLevel ?? 'high',
        t.confidenceReason || t.matchReason || '',
        t.transferPairId ?? '',
        toDollars(t.amountCents),
        toDollars(effectiveDeductibleCents(t)),
      ];
    }),
  ];
  const ledgerSheet = XLSX.utils.aoa_to_sheet(ledgerRows);
  ledgerSheet['!cols'] = [
    { wch: 12 },
    { wch: 26 },
    { wch: 22 },
    { wch: 38 },
    { wch: 12 },
    { wch: 30 },
    { wch: 14 },
    { wch: 24 },
    { wch: 14 },
    { wch: 11 },
    { wch: 40 },
    { wch: 22 },
    { wch: 14 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, ledgerSheet, 'Full Ledger');

  return wb;
}

export function downloadCpaWorkbook(
  accounts: FinancialAccount[],
  transactions: Transaction[],
  statements: FinancialStatements,
  companyName = 'ChartroomERP',
): void {
  const wb = buildCpaWorkbook(accounts, transactions, statements, companyName);
  const safeSlug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'chartroom';
  const year = new Date().toISOString().slice(0, 4);
  XLSX.writeFile(wb, `${safeSlug}_cpa_workbook_${year}.xlsx`);
}
