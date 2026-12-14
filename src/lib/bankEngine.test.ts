import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeVendorName,
  parseBankCsv,
  previewBankTransactions,
} from './bankEngine.ts';
import type { CategorizationRule, Project, Transaction } from '../shared/types.ts';

test('parseBankCsv parses quoted descriptions and negative amounts cleanly', () => {
  const csv = [
    'Date,Description,Amount',
    '2026-11-12,"MCMASTER-CARR #4821, ELMHURST IL",-482.50',
    '11/15/2026,"WIRE DEPOSIT - PELAGIC ROBOTICS",18500.00',
  ].join('\n');

  const rows = parseBankCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].txDate, '2026-11-12');
  assert.equal(rows[0].amountCents, -48250);
  assert.equal(rows[1].txDate, '2026-11-15');
  assert.equal(rows[1].amountCents, 1850000);
});

test('normalizeVendorName cleans POS prefixes and known engineering suppliers', () => {
  assert.equal(normalizeVendorName('SQ *MCMASTER-CARR #4821'), 'McMaster-Carr');
  assert.equal(normalizeVendorName('DIGIKEY ELECTRONICS 21899'), 'Digi-Key Electronics');
  assert.equal(normalizeVendorName('XOMETRY INC REF#9912'), 'Xometry');
});

test('previewBankTransactions applies learned rules with explainable match reasons and detects duplicates', () => {
  const rules: CategorizationRule[] = [
    {
      id: 'rule-1',
      vendorPattern: 'McMaster-Carr',
      normalizedVendor: 'McMaster-Carr',
      category: 'Materials & Hardware',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Materials & COGS',
      confidenceHits: 6,
      explanation: 'Fasteners and O-rings for subsea housings',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];

  const existing: Transaction[] = [
    {
      id: 'tx-existing',
      txDate: '2026-11-01',
      rawDescription: 'MCMASTER-CARR #4821',
      vendorName: 'McMaster-Carr',
      amountCents: -12000,
      txType: 'Expense',
      category: 'Materials & Hardware',
      isTaxDeductible: true,
      taxFlag: 'Materials & COGS',
      isRecurring: true,
      matchReason: 'Learned rule',
      status: 'Approved',
      createdAt: '2026-11-01T00:00:00Z',
    },
  ];

  const projects: Project[] = [];

  const rawRows = parseBankCsv(
    [
      'Date,Description,Amount',
      '2026-11-01,"MCMASTER-CARR #4821",-120.00',
      '2026-11-18,"MCMASTER-CARR #4821",-340.25',
      '2026-11-20,"RIGOL TECHNOLOGIES OSCILLOSCOPE",-3200.00',
    ].join('\n'),
  );

  const preview = previewBankTransactions(rawRows, rules, existing, projects);
  assert.equal(preview.length, 3);
  assert.equal(preview[0].isDuplicate, true);
  assert.equal(preview[1].isDuplicate, false);
  assert.equal(preview[1].matchedRuleId, 'rule-1');
  assert.equal(preview[1].isRecurring, true);
  assert.match(preview[1].matchReason, /Matched learned rule "McMaster-Carr"/);
  assert.equal(preview[2].txType, 'Asset');
  assert.equal(preview[2].taxFlag, 'Equipment / Section 179');
});
