import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFinancialStatements, formatCurrency } from './financialEngine.ts';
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
