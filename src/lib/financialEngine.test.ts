import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFinancialStatements, formatCurrency } from './financialEngine.ts';
import { buildCpaWorkbook } from './cpaExport.ts';
import { normalizeTaxFlagForType } from './taxCategories.ts';
import type { Bill, FinancialAccount, Invoice, Transaction } from '../shared/types.ts';

test('computeFinancialStatements aggregates P&L, excludes linked transfers, and computes 50% meals tax deduction', () => {
  const accounts: FinancialAccount[] = [
    {
      id: 'acc-1',
      name: 'US Bank Checking',
      accountType: 'Checking',
      institution: 'US Bank',
      last4: '4821',
      balanceCents: 10000000, // $100,000
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'acc-2',
      name: 'US Bank Business Card',
      accountType: 'Credit Card',
      institution: 'US Bank',
      last4: '9012',
      balanceCents: -250000, // $2,500 liability
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const invoices: Invoice[] = [
    {
      id: 'inv-1',
      invoiceNumber: 'INV-101',
      companyId: 'comp-1',
      projectId: 'proj-1',
      amountCents: 1500000, // $15,000 AR
      status: 'Sent',
      issuedDate: '2026-12-01',
      dueDate: '2026-12-31',
      notes: '',
    },
  ];

  const bills: Bill[] = [
    {
      id: 'bill-1',
      billNumber: 'BILL-1',
      vendorName: 'Xometry',
      projectId: 'proj-1',
      category: 'Machining',
      amountCents: 300000, // $3,000 open bill
      status: 'Open',
      dueDate: '2026-12-20',
      isTaxDeductible: true,
      taxFlag: 'R&D Activity',
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 't-1',
      accountId: 'acc-1',
      txDate: '2026-11-05',
      rawDescription: 'PELAGIC WIRE',
      vendorName: 'Pelagic Robotics',
      amountCents: 2500000,
      txType: 'Income',
      category: 'Engineering & Product Revenue',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: false,
      matchReason: 'Deposit',
      status: 'Approved',
      createdAt: '2026-11-05T00:00:00Z',
    },
    {
      id: 't-2',
      accountId: 'acc-1',
      txDate: '2026-11-10',
      rawDescription: 'MCMASTER-CARR',
      vendorName: 'McMaster-Carr',
      amountCents: -400000,
      txType: 'Expense',
      category: 'Materials & Hardware',
      isTaxDeductible: true,
      taxFlag: 'Materials & COGS',
      isRecurring: true,
      matchReason: 'Rule',
      status: 'Approved',
      createdAt: '2026-11-10T00:00:00Z',
    },
    {
      id: 't-3',
      accountId: 'acc-2',
      txDate: '2026-11-14',
      rawDescription: 'DIGIKEY',
      vendorName: 'Digi-Key Electronics',
      amountCents: -200000,
      txType: 'Expense',
      category: 'Subsea & Electronics R&D',
      isTaxDeductible: true,
      taxFlag: 'R&D Activity',
      isRecurring: true,
      matchReason: 'Rule',
      status: 'Approved',
      createdAt: '2026-11-14T00:00:00Z',
    },
    {
      id: 't-4',
      accountId: 'acc-1',
      txDate: '2026-11-20',
      rawDescription: 'PRESSURE TEST CHAMBER',
      vendorName: 'HydroTest Labs',
      amountCents: -500000,
      txType: 'Asset',
      category: 'Shop & Lab Equipment',
      isTaxDeductible: true,
      taxFlag: 'Equipment / Section 179',
      isRecurring: false,
      matchReason: 'Equipment',
      status: 'Approved',
      createdAt: '2026-11-20T00:00:00Z',
    },
    {
      id: 't-5',
      accountId: 'acc-2',
      txDate: '2026-11-21',
      rawDescription: 'GODADDY.COM WEB HOSTING',
      vendorName: 'GoDaddy',
      amountCents: -20000, // $200
      txType: 'Expense',
      category: 'Website, Domains & Cloud Hosting',
      isTaxDeductible: true,
      taxFlag: 'Website & Cloud Hosting',
      isRecurring: true,
      matchReason: 'Hosting rule',
      status: 'Approved',
      createdAt: '2026-11-21T00:00:00Z',
    },
    {
      id: 't-6',
      accountId: 'acc-2',
      txDate: '2026-11-22',
      rawDescription: 'CLIENT LUNCH BISTRO',
      vendorName: 'Client Lunch Bistro',
      amountCents: -10000, // $100 -> $50 deductible
      txType: 'Expense',
      category: 'Business Meals (50% Deductible)',
      isTaxDeductible: true,
      taxFlag: 'Business Meals (50%)',
      isRecurring: false,
      matchReason: 'Meals heuristic',
      status: 'Approved',
      createdAt: '2026-11-22T00:00:00Z',
    },
    {
      id: 't-7',
      accountId: 'acc-1',
      txDate: '2026-11-25',
      rawDescription: 'US BANK CC AUTOPAY',
      vendorName: 'Credit Card Payment',
      amountCents: -250000,
      txType: 'Transfer',
      category: 'Credit Card Payment',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: true,
      matchReason: 'Linked transfer',
      transferPairId: 't-8',
      status: 'Reconciled',
      createdAt: '2026-11-25T00:00:00Z',
    },
    {
      id: 't-8',
      accountId: 'acc-2',
      txDate: '2026-11-26',
      rawDescription: 'ONLINE PAYMENT - THANK YOU',
      vendorName: 'Credit Card Payment',
      amountCents: 250000,
      txType: 'Transfer',
      category: 'Credit Card Payment',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: true,
      matchReason: 'Linked transfer',
      transferPairId: 't-7',
      status: 'Reconciled',
      createdAt: '2026-11-26T00:00:00Z',
    },
  ];

  const statements = computeFinancialStatements(accounts, transactions, invoices, bills);
  assert.equal(statements.pnl.revenueCents, 2500000);
  assert.equal(statements.pnl.cogsCents, 400000);
  assert.equal(statements.pnl.rdExpensesCents, 200000);
  assert.equal(statements.pnl.websiteAndSoftwareCents, 20000);
  assert.equal(statements.pnl.operatingExpensesCents, 30000);
  assert.equal(statements.pnl.transfersExcludedCount, 2);
  assert.equal(statements.pnl.transfersExcludedCents, 500000);
  assert.equal(statements.pnl.grossProfitCents, 2100000);
  assert.equal(statements.pnl.netIncomeCents, 1870000);
  assert.equal(statements.balanceSheet.totalAssetsCents, 10000000 + 1500000 + 500000);
  assert.equal(statements.balanceSheet.totalLiabilitiesCents, 250000 + 300000);
  // Deductibles: 400000 + 200000 + 500000 + 20000 + 5000 (50% of 10000) = 1,125,000
  assert.equal(statements.taxSummary.totalDeductibleCents, 1125000);
  assert.equal(statements.taxSummary.websiteAndCloudCents, 20000);
  assert.equal(statements.taxSummary.mealsDeductibleCents, 5000);
  assert.equal(formatCurrency(1870000), '$18,700.00');
});

test('excludes owner contributions, loans, and tax refunds from taxable revenue, offsets vendor refunds, and builds 4-sheet CPA workbook', () => {
  const accounts: FinancialAccount[] = [
    {
      id: 'acc-1',
      name: 'US Bank Checking',
      accountType: 'Checking',
      institution: 'US Bank',
      last4: '4821',
      balanceCents: 6000000,
      updatedAt: '2025-12-01T00:00:00Z',
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx-rev',
      accountId: 'acc-1',
      txDate: '2025-07-01',
      rawDescription: 'CLIENT PAYMENT ACME',
      vendorName: 'Acme Corp',
      amountCents: 1000000, // $10,000 taxable revenue
      txType: 'Income',
      category: 'Client Payment',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: false,
      matchReason: 'Deposit',
      confidenceLevel: 'low',
      reviewStatus: 'needs_review',
      confidenceReason: 'Confirm client revenue vs owner funding',
      status: 'Approved',
      createdAt: '2025-07-01T00:00:00Z',
    },
    {
      id: 'tx-owner',
      accountId: 'acc-1',
      txDate: '2025-07-02',
      rawDescription: 'OWNER CONTRIBUTION',
      vendorName: 'Owner Funding',
      amountCents: 2500000, // $25,000 non-taxable equity
      txType: 'Equity',
      category: 'Owner Contribution / Capital Funding',
      isTaxDeductible: false,
      taxFlag: 'Non-Taxable Inflow',
      isRecurring: false,
      matchReason: 'Owner equity',
      confidenceLevel: 'high',
      reviewStatus: 'verified',
      status: 'Approved',
      createdAt: '2025-07-02T00:00:00Z',
    },
    {
      id: 'tx-loan',
      accountId: 'acc-1',
      txDate: '2025-07-03',
      rawDescription: 'SBA LOAN PROCEEDS',
      vendorName: 'SBA Loan',
      amountCents: 1500000, // $15,000 liability
      txType: 'Liability',
      category: 'Bank / SBA Loan Proceeds',
      isTaxDeductible: false,
      taxFlag: 'Non-Taxable Inflow',
      isRecurring: false,
      matchReason: 'Loan proceeds',
      confidenceLevel: 'high',
      reviewStatus: 'verified',
      status: 'Approved',
      createdAt: '2025-07-03T00:00:00Z',
    },
    {
      id: 'tx-exp',
      accountId: 'acc-1',
      txDate: '2025-07-04',
      rawDescription: 'AWS CLOUD',
      vendorName: 'AWS',
      amountCents: -100000, // $1,000 deductible expense
      txType: 'Expense',
      category: 'Website, Domains & Cloud Hosting',
      isTaxDeductible: true,
      taxFlag: 'Website & Cloud Hosting',
      isRecurring: true,
      matchReason: 'Heuristic',
      confidenceLevel: 'medium',
      reviewStatus: 'ok',
      status: 'Approved',
      createdAt: '2025-07-04T00:00:00Z',
    },
    {
      id: 'tx-refund',
      accountId: 'acc-1',
      txDate: '2025-07-05',
      rawDescription: 'AWS REFUND CREDIT',
      vendorName: 'AWS Refund',
      amountCents: 20000, // $200 offsets operating expense
      txType: 'Refund',
      category: 'Vendor Refund / Rebate',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: false,
      matchReason: 'Vendor refund',
      confidenceLevel: 'high',
      reviewStatus: 'verified',
      status: 'Approved',
      createdAt: '2025-07-05T00:00:00Z',
    },
    {
      id: 'tx-tax',
      accountId: 'acc-1',
      txDate: '2025-07-06',
      rawDescription: 'IRS ESTIMATED TAX',
      vendorName: 'IRS',
      amountCents: -300000, // $3,000 non-deductible tax
      txType: 'Expense',
      category: 'Federal / State Income Tax Payment',
      isTaxDeductible: false,
      taxFlag: 'Non-Deductible Tax Payment',
      isRecurring: false,
      matchReason: 'Tax payment',
      confidenceLevel: 'high',
      reviewStatus: 'verified',
      status: 'Approved',
      createdAt: '2025-07-06T00:00:00Z',
    },
    {
      id: 'tx-draw',
      accountId: 'acc-1',
      txDate: '2025-07-07',
      rawDescription: 'OWNER DRAW',
      vendorName: 'Owner Draw',
      amountCents: -500000, // $5,000 equity draw
      txType: 'Equity',
      category: 'Owner Draw / Distribution',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: false,
      matchReason: 'Owner draw',
      confidenceLevel: 'high',
      reviewStatus: 'verified',
      status: 'Approved',
      createdAt: '2025-07-07T00:00:00Z',
    },
    {
      id: 'tx-ebay-personal',
      accountId: 'acc-1',
      txDate: '2025-07-08',
      rawDescription: 'EBAY COMMERCE INC PAYOUT',
      vendorName: 'eBay Personal Item',
      amountCents: 32500, // $325 already-taxed personal sale
      txType: 'Income',
      category: 'Non-Taxable Income',
      isTaxDeductible: false,
      taxFlag: 'Non-Taxable Inflow',
      isRecurring: false,
      matchReason: 'Manual classification',
      confidenceLevel: 'high',
      reviewStatus: 'verified',
      status: 'Approved',
      createdAt: '2025-07-08T00:00:00Z',
    },
  ];

  // normalizeTaxFlagForType must preserve Non-Taxable Inflow for Income
  assert.deepEqual(normalizeTaxFlagForType('Income', 'Non-Taxable Inflow', true, 32500), {
    taxFlag: 'Non-Taxable Inflow',
    isTaxDeductible: false,
  });

  const statements = computeFinancialStatements(accounts, transactions, [], []);
  // Only Acme payment ($10,000) is taxable revenue! eBay ($325) is excluded.
  assert.equal(statements.pnl.revenueCents, 1000000);
  assert.equal(statements.pnl.nonTaxableInflowsCents, 4032500);
  assert.equal(statements.pnl.nonTaxableInflowsCount, 3);
  assert.equal(statements.pnl.refundOffsetsCents, 20000);
  assert.equal(statements.pnl.nonDeductibleTaxesCents, 300000);
  assert.equal(statements.pnl.netIncomeCents, 620000); // $10,000 - ($1,000 - $200) - $3,000 tax paid
  assert.equal(statements.balanceSheet.loansPayableCents, 1500000);
  assert.equal(statements.balanceSheet.ownerContributionsCents, 2500000);
  assert.equal(statements.balanceSheet.ownerDrawsCents, 500000);
  assert.equal(statements.cashFlow.financingCashFlowCents, 3500000); // $25k + $15k - $5k
  assert.equal(statements.taxSummary.needsReviewCount, 1);
  assert.equal(statements.taxSummary.verifyCount, 1);
  assert.equal(statements.taxSummary.totalDeductibleCents, 100000);

  const wb = buildCpaWorkbook(accounts, transactions, statements, 'Test Marine Co');
  assert.deepEqual(wb.SheetNames, [
    'P&L Summary',
    'Tax Deductions',
    'Non-Taxable & Owner Funds',
    'Full Ledger',
  ]);
  const nonTaxRows = JSON.stringify(wb.Sheets['Non-Taxable & Owner Funds']);
  assert.match(nonTaxRows, /Non-Taxable Income/);
  assert.match(nonTaxRows, /eBay Personal Item/);
});

