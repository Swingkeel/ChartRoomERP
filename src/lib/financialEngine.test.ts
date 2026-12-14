import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFinancialStatements, formatCurrency } from './financialEngine.ts';
import type { Bill, FinancialAccount, Invoice, Transaction } from '../shared/types.ts';

test('computeFinancialStatements aggregates P&L, Balance Sheet, Cash Flow, and Tax Readiness', () => {
  const accounts: FinancialAccount[] = [
    {
      id: 'acc-1',
      name: 'Mercury Checking',
      accountType: 'Checking',
      institution: 'Mercury',
      balanceCents: 10000000, // $100,000
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'acc-2',
      name: 'Business Card',
      accountType: 'Credit Card',
      institution: 'Mercury',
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
  ];

  const statements = computeFinancialStatements(accounts, transactions, invoices, bills);
  assert.equal(statements.pnl.revenueCents, 2500000);
  assert.equal(statements.pnl.cogsCents, 400000);
  assert.equal(statements.pnl.rdExpensesCents, 200000);
  assert.equal(statements.pnl.grossProfitCents, 2100000);
  assert.equal(statements.pnl.netIncomeCents, 1900000);
  assert.equal(statements.balanceSheet.totalAssetsCents, 10000000 + 1500000 + 500000);
  assert.equal(statements.balanceSheet.totalLiabilitiesCents, 250000 + 300000);
  assert.equal(statements.taxSummary.totalDeductibleCents, 1100000);
  assert.equal(statements.taxSummary.rdQualifiedCents, 200000);
  assert.equal(statements.taxSummary.section179EquipmentCents, 500000);
  assert.equal(formatCurrency(1900000), '$19,000.00');
});
