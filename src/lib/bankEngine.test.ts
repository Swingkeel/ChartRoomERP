import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLikelyInvertedCreditCardSigns,
  normalizeVendorName,
  parseBankCsv,
  parseOfxOrQfx,
  previewBankTransactions,
} from './bankEngine.ts';
import type { CategorizationRule, FinancialAccount, Project, Transaction } from '../shared/types.ts';

test('parseBankCsv parses quoted descriptions, US Bank Transaction DEBIT/CREDIT, and negative amounts cleanly', () => {
  const csv = [
    'Date,Transaction,Name,Memo,Amount',
    '2025-04-10,DEBIT,"MCMASTER-CARR #4821","ELMHURST IL",482.50',
    '04/15/2025,CREDIT,"WIRE DEPOSIT - PELAGIC ROBOTICS","",18500.00',
  ].join('\n');

  const rows = parseBankCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].txDate, '2025-04-10');
  assert.equal(rows[0].amountCents, -48250);
  assert.match(rows[0].rawDescription, /MCMASTER-CARR #4821/);
  assert.equal(rows[1].txDate, '2025-04-15');
  assert.equal(rows[1].amountCents, 1850000);
});

test('parseOfxOrQfx extracts SGML/XML account hints, FITIDs, and signed amounts', () => {
  const qfx = `
OFXHEADER:100
<OFX>
<CREDITCARDMSGSRSV1>
<CCSTMTTRNRS>
<CCSTMTRS>
<CCACCTFROM>
<ACCTID>4111222233339012
</CCACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20250502120000
<TRNAMT>-149.00
<FITID>FIT20250502001
<NAME>GODADDY.COM WEB HOSTING
<MEMO>RENEWAL
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20250505120000
<TRNAMT>1250.00
<FITID>FIT20250505002
<NAME>ONLINE PAYMENT - THANK YOU
</STMTTRN>
</BANKTRANLIST>
</CCSTMTRS>
</CCSTMTTRNRS>
</CREDITCARDMSGSRSV1>
</OFX>`;

  const parsed = parseOfxOrQfx(qfx);
  assert.equal(parsed.accountHintType, 'Credit Card');
  assert.equal(parsed.accountHintLast4, '9012');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].txDate, '2025-05-02');
  assert.equal(parsed.rows[0].amountCents, -14900);
  assert.equal(parsed.rows[0].externalFitId, 'FIT20250502001');
  assert.equal(parsed.rows[1].amountCents, 125000);
});

test('normalizeVendorName cleans POS prefixes and recognizes hosting and engineering vendors', () => {
  assert.equal(normalizeVendorName('SQ *MCMASTER-CARR #4821'), 'McMaster-Carr');
  assert.equal(normalizeVendorName('DIGIKEY ELECTRONICS 21899'), 'Digi-Key Electronics');
  assert.equal(normalizeVendorName('XOMETRY INC REF#9912'), 'Xometry');
  assert.equal(normalizeVendorName('GODADDY.COM*HOSTING 480-5058855'), 'GoDaddy');
});

test('classifies website hosting separately from generic operating expenses and detects CC payments as Transfer', () => {
  const accounts: FinancialAccount[] = [
    {
      id: 'acc-chk',
      name: 'US Bank Checking',
      accountType: 'Checking',
      institution: 'US Bank',
      last4: '4821',
      balanceCents: 5000000,
      updatedAt: '2025-06-01T00:00:00Z',
    },
    {
      id: 'acc-cc',
      name: 'US Bank Business Card',
      accountType: 'Credit Card',
      institution: 'US Bank',
      last4: '9012',
      balanceCents: -125000,
      updatedAt: '2025-06-01T00:00:00Z',
    },
  ];

  const checkingRows = parseBankCsv(
    [
      'Date,Description,Amount',
      '2025-05-01,"GODADDY.COM WEB HOSTING",-149.00',
      '2025-05-04,"US BANK CC AUTOPAY PAYMENT",-1250.00',
    ].join('\n'),
  );

  const checkingPreview = previewBankTransactions(checkingRows, [], [], [], {
    targetAccountId: 'acc-chk',
    accounts,
  });

  assert.equal(checkingPreview[0].category, 'Website, Domains & Cloud Hosting');
  assert.equal(checkingPreview[0].taxFlag, 'Website & Cloud Hosting');
  assert.equal(checkingPreview[0].isTaxDeductible, true);

  assert.equal(checkingPreview[1].txType, 'Transfer');
  assert.equal(checkingPreview[1].category, 'Credit Card Payment');
  assert.equal(checkingPreview[1].isTaxDeductible, false);
  assert.equal(checkingPreview[1].taxFlag, 'None');

  // Now simulate existing checking autopay and import an inverted Credit Card CSV
  const existingAfterChecking: Transaction[] = [
    {
      id: 'tx-chk-autopay',
      accountId: 'acc-chk',
      txDate: '2025-05-04',
      rawDescription: 'US BANK CC AUTOPAY PAYMENT',
      vendorName: 'Credit Card Payment',
      amountCents: -125000,
      txType: 'Transfer',
      category: 'Credit Card Payment',
      isTaxDeductible: false,
      taxFlag: 'None',
      isRecurring: false,
      matchReason: 'Credit card payment outflow',
      status: 'Approved',
      createdAt: '2025-05-04T00:00:00Z',
    },
  ];

  const ccRawPositiveCharges = parseBankCsv(
    [
      'Date,Description,Amount',
      '2025-05-02,"CLOUDFLARE PRO HOSTING",89.00',
      '2025-05-03,"RUTHS CHRIS STEAKHOUSE CLIENT DINNER",180.00',
      '2025-05-05,"ONLINE PAYMENT - THANK YOU",-1250.00',
    ].join('\n'),
  );

  assert.equal(detectLikelyInvertedCreditCardSigns(ccRawPositiveCharges, 'Credit Card'), true);

  const ccPreview = previewBankTransactions(ccRawPositiveCharges, [], existingAfterChecking, [], {
    targetAccountId: 'acc-cc',
    accounts,
    invertSigns: true,
  });

  assert.equal(ccPreview[0].amountCents, -8900);
  assert.equal(ccPreview[0].taxFlag, 'Website & Cloud Hosting');
  assert.equal(ccPreview[1].amountCents, -18000);
  assert.equal(ccPreview[1].taxFlag, 'Business Meals (50%)');
  assert.equal(ccPreview[2].amountCents, 125000);
  assert.equal(ccPreview[2].txType, 'Transfer');
  assert.equal(ccPreview[2].matchedTransferId, 'tx-chk-autopay');
});

test('previewBankTransactions evaluates multi-condition rules (account, amount range, priority, matchMode)', () => {
  const rules: CategorizationRule[] = [
    {
      id: 'rule-amazon-small',
      vendorPattern: 'Amazon',
      matchMode: 'contains',
      normalizedVendor: 'Amazon Business',
      category: 'General Operating',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Operating Expense',
      direction: 'outflow',
      maxAmountCents: 49999,
      priority: 100,
      confidenceHits: 5,
      explanation: 'Routine supplies under $500',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'rule-amazon-equip',
      vendorPattern: '^AMAZON',
      matchMode: 'regex',
      normalizedVendor: 'Amazon Equipment',
      category: 'Shop & Lab Equipment',
      txType: 'Asset',
      isTaxDeductible: true,
      taxFlag: 'Equipment / Section 179',
      accountId: 'acc-cc',
      direction: 'outflow',
      minAmountCents: 50000,
      priority: 200,
      confidenceHits: 1,
      explanation: 'Card purchases >= $500 are equipment',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];

  const rows = parseBankCsv(
    [
      'Date,Description,Amount',
      '2025-05-10,"AMAZON MARKETPLACE",-45.00',
      '2025-05-11,"AMAZON WORKSTATION",-1200.00',
    ].join('\n'),
  );

  const preview = previewBankTransactions(rows, rules, [], [], { targetAccountId: 'acc-cc' });
  assert.equal(preview[0].matchedRuleId, 'rule-amazon-small');
  assert.equal(preview[0].taxFlag, 'Operating Expense');
  assert.equal(preview[1].matchedRuleId, 'rule-amazon-equip');
  assert.equal(preview[1].txType, 'Asset');
  assert.equal(preview[1].taxFlag, 'Equipment / Section 179');
});

test('classifies owner funding, loans, vendor refunds, tax payments, and flags ambiguous deposits for review', () => {
  const rows = parseBankCsv(
    [
      'Date,Description,Amount',
      '2025-06-01,"OWNER CONTRIBUTION CAPITAL FUNDING",20000.00',
      '2025-06-02,"SHAREHOLDER LOAN PROCEEDS",10000.00',
      '2025-06-03,"SBA LOAN ADVANCE PROCEEDS",15000.00',
      '2025-06-04,"DIGIKEY REFUND ORDER 9981",145.00',
      '2025-06-05,"IRS USATAXPYMT ESTIMATED TAX",-4200.00',
      '2025-06-06,"OWNER DRAW PERSONAL DISTRIBUTION",-1500.00',
      '2025-06-07,"IRS TREAS 310 TAX REFUND",820.00',
      '2025-06-08,"LOAN INTEREST PAYMENT",-210.00',
      '2025-06-09,"LOAN PRINCIPAL REPAYMENT",-800.00',
      '2025-06-10,"MOBILE CHECK DEPOSIT #1042",5000.00',
      '2025-06-11,"EBAY COMMERCE INC PAYOUT",325.00',
    ].join('\n'),
  );

  const preview = previewBankTransactions(rows, [], [], []);
  // Owner contribution -> Equity, Non-Taxable Inflow, not Income
  assert.equal(preview[0].txType, 'Equity');
  assert.equal(preview[0].taxFlag, 'Non-Taxable Inflow');
  assert.equal(preview[0].reviewStatus, 'needs_review');
  // Shareholder loan -> Liability, Non-Taxable Inflow
  assert.equal(preview[1].txType, 'Liability');
  assert.equal(preview[1].taxFlag, 'Non-Taxable Inflow');
  // SBA loan -> Liability, Non-Taxable Inflow
  assert.equal(preview[2].txType, 'Liability');
  assert.equal(preview[2].taxFlag, 'Non-Taxable Inflow');
  // Vendor refund -> Refund offset
  assert.equal(preview[3].txType, 'Refund');
  assert.equal(preview[3].isTaxDeductible, false);
  // Income tax payment -> Non-Deductible Tax Payment
  assert.equal(preview[4].txType, 'Expense');
  assert.equal(preview[4].taxFlag, 'Non-Deductible Tax Payment');
  assert.equal(preview[4].isTaxDeductible, false);
  // Owner draw -> Equity
  assert.equal(preview[5].txType, 'Equity');
  assert.equal(preview[5].isTaxDeductible, false);
  // Tax refund -> Refund, Non-Taxable Inflow
  assert.equal(preview[6].txType, 'Refund');
  assert.equal(preview[6].taxFlag, 'Non-Taxable Inflow');
  // Loan interest -> deductible Expense
  assert.equal(preview[7].txType, 'Expense');
  assert.equal(preview[7].taxFlag, 'Loan Interest');
  assert.equal(preview[7].isTaxDeductible, true);
  // Loan principal -> Liability, non-deductible
  assert.equal(preview[8].txType, 'Liability');
  assert.equal(preview[8].isTaxDeductible, false);
  // Ambiguous deposit -> conservative default Income + low confidence needs_review alert
  assert.equal(preview[9].txType, 'Income');
  assert.equal(preview[9].confidenceLevel, 'low');
  assert.equal(preview[9].reviewStatus, 'needs_review');
  assert.match(preview[9].confidenceReason ?? '', /owner|loan/i);
  // eBay resale payout -> conservative default Income + needs_review prompt to switch to Non-Taxable Income
  assert.equal(preview[10].txType, 'Income');
  assert.equal(preview[10].confidenceLevel, 'low');
  assert.equal(preview[10].reviewStatus, 'needs_review');
  assert.match(preview[10].confidenceReason ?? '', /Non-Taxable Income/i);
});

