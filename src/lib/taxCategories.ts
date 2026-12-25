import type { TaxFlag, TransactionType } from '../shared/types.ts';

export interface CorporateCategoryDef {
  category: string;
  defaultTaxFlag: TaxFlag;
  defaultTxType: TransactionType;
  isTaxDeductible: boolean;
  deductibleRatio: number;
  taxLineHint: string;
}

export const CORPORATE_CATEGORIES: CorporateCategoryDef[] = [
  {
    category: 'Website, Domains & Cloud Hosting',
    defaultTaxFlag: 'Website & Cloud Hosting',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Digital infrastructure, domains, CDN & web hosting',
  },
  {
    category: 'Software & SaaS Subscriptions',
    defaultTaxFlag: 'Software & SaaS',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Ordinary & necessary productivity and business SaaS',
  },
  {
    category: 'Engineering Software & Hosting',
    defaultTaxFlag: 'Software & SaaS',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'CAD, EDA, simulation & compute subscriptions',
  },
  {
    category: 'Subsea & Electronics R&D',
    defaultTaxFlag: 'R&D Activity',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'IRC §41 R&D Tax Credit / §174 prototype research',
  },
  {
    category: 'Custom Machining & Fabrication',
    defaultTaxFlag: 'R&D Activity',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'IRC §41 prototype fabrication & engineering test parts',
  },
  {
    category: 'Materials & Hardware',
    defaultTaxFlag: 'Materials & COGS',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Cost of Goods Sold (Form 1125-A direct materials)',
  },
  {
    category: 'Contract Labor & 1099 Services',
    defaultTaxFlag: 'Contract Labor / 1099',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Outside contractors (Schedule C Line 11 / Form 1099-NEC)',
  },
  {
    category: 'Advertising & Marketing',
    defaultTaxFlag: 'Advertising & Marketing',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Brand, digital ads, trade shows & campaigns (Line 8)',
  },
  {
    category: 'Legal, Accounting & Professional',
    defaultTaxFlag: 'Legal & Professional',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'CPA, tax prep, legal counsel & patent filings (Line 17)',
  },
  {
    category: 'Business Insurance',
    defaultTaxFlag: 'Business Insurance',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'General liability, E&O, cyber & property policies (Line 15)',
  },
  {
    category: 'Bank & Merchant Processing Fees',
    defaultTaxFlag: 'Bank & Merchant Fees',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Stripe/Square/ACH fees, wire charges & account fees',
  },
  {
    category: 'Business Meals (50% Deductible)',
    defaultTaxFlag: 'Business Meals (50%)',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 0.5,
    taxLineHint: 'Client & travel meals subject to 50% statutory limit',
  },
  {
    category: 'Travel & Field Trials',
    defaultTaxFlag: 'Travel Expense',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Airfare, lodging & transit for business travel (Line 24a)',
  },
  {
    category: 'Vehicle & Fleet Transport',
    defaultTaxFlag: 'Vehicle Expense',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Fuel, commercial fleet, parking & tolls (Line 9)',
  },
  {
    category: 'Facilities, Rent & Warehouse',
    defaultTaxFlag: 'Facilities & Rent',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Shop, lab, or commercial office lease (Line 20b)',
  },
  {
    category: 'Office & Connectivity',
    defaultTaxFlag: 'Home Office',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Internet, telecom, and office supplies (Form 8829 / Line 18)',
  },
  {
    category: 'Payroll, Benefits & Employer Taxes',
    defaultTaxFlag: 'Payroll & Benefits',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'W-2 wages, benefits & employer payroll taxes',
  },
  {
    category: 'Utilities & Shipping',
    defaultTaxFlag: 'Operating Expense',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Freight, parcel shipping, power & utilities',
  },
  {
    category: 'Shop & Lab Equipment',
    defaultTaxFlag: 'Equipment / Section 179',
    defaultTxType: 'Asset',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Capital equipment eligible for Section 179 / Form 4562',
  },
  {
    category: 'General Operating',
    defaultTaxFlag: 'Operating Expense',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'General ordinary business expense',
  },
  {
    category: 'Engineering & Product Revenue',
    defaultTaxFlag: 'None',
    defaultTxType: 'Income',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Gross receipts / client revenue',
  },
  {
    category: 'Client Payment',
    defaultTaxFlag: 'None',
    defaultTxType: 'Income',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Customer payment / invoice settlement',
  },
  {
    category: 'Other Income & Interest',
    defaultTaxFlag: 'None',
    defaultTxType: 'Income',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Bank interest, rebates, or miscellaneous credits',
  },
  {
    category: 'Non-Taxable Income',
    defaultTaxFlag: 'Non-Taxable Inflow',
    defaultTxType: 'Income',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Already-taxed personal item sales (e.g., eBay), reimbursements, or non-taxable inflows',
  },
  {
    category: 'Credit Card Payment',
    defaultTaxFlag: 'None',
    defaultTxType: 'Transfer',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Linked card payoff (excluded from P&L & tax expenses)',
  },
  {
    category: 'Internal Transfer',
    defaultTaxFlag: 'None',
    defaultTxType: 'Transfer',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Inter-account cash transfer (excluded from P&L)',
  },
  {
    category: 'Business Loan Interest',
    defaultTaxFlag: 'Loan Interest',
    defaultTxType: 'Expense',
    isTaxDeductible: true,
    deductibleRatio: 1,
    taxLineHint: 'Interest portion of business loan / LOC (deductible; excludes principal)',
  },
  {
    category: 'Federal / State Income Tax Payment',
    defaultTaxFlag: 'Non-Deductible Tax Payment',
    defaultTxType: 'Expense',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'IRS / state income or estimated tax payments (not deductible)',
  },
  {
    category: 'Sales Tax Remittance',
    defaultTaxFlag: 'Non-Deductible Tax Payment',
    defaultTxType: 'Expense',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Collected sales tax remitted to state agency (pass-through liability)',
  },
  {
    category: 'Owner Contribution / Capital Funding',
    defaultTaxFlag: 'Non-Taxable Inflow',
    defaultTxType: 'Equity',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'After-tax personal capital invested by owner (NOT taxable income)',
  },
  {
    category: 'Owner Draw / Distribution',
    defaultTaxFlag: 'None',
    defaultTxType: 'Equity',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Non-deductible owner draw or equity distribution',
  },
  {
    category: 'Owner / Shareholder Loan Proceeds',
    defaultTaxFlag: 'Non-Taxable Inflow',
    defaultTxType: 'Liability',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Loan from owner/shareholder owed back by company (NOT taxable income)',
  },
  {
    category: 'Bank / SBA Loan Proceeds',
    defaultTaxFlag: 'Non-Taxable Inflow',
    defaultTxType: 'Liability',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Loan or line-of-credit advance (liability, NOT taxable income)',
  },
  {
    category: 'Loan Principal Repayment',
    defaultTaxFlag: 'None',
    defaultTxType: 'Liability',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Principal repayment reduces liability (non-deductible; split interest separately)',
  },
  {
    category: 'Vendor Refund / Rebate',
    defaultTaxFlag: 'None',
    defaultTxType: 'Refund',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Offsets prior expenses rather than inflating taxable gross revenue',
  },
  {
    category: 'Tax Refund (Non-Income)',
    defaultTaxFlag: 'Non-Taxable Inflow',
    defaultTxType: 'Refund',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Federal/state tax overpayment refund (excluded from taxable revenue)',
  },
  {
    category: 'Owner Draw / Non-Deductible',
    defaultTaxFlag: 'None',
    defaultTxType: 'Equity',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Non-deductible equity draw or distribution',
  },
];

export const TRANSACTION_TYPES: TransactionType[] = [
  'Expense',
  'Income',
  'Asset',
  'Transfer',
  'Equity',
  'Liability',
  'Refund',
];

export const TAX_FLAGS: TaxFlag[] = [
  'None',
  'Website & Cloud Hosting',
  'Software & SaaS',
  'R&D Activity',
  'Equipment / Section 179',
  'Materials & COGS',
  'Contract Labor / 1099',
  'Advertising & Marketing',
  'Legal & Professional',
  'Business Insurance',
  'Bank & Merchant Fees',
  'Business Meals (50%)',
  'Travel Expense',
  'Vehicle Expense',
  'Facilities & Rent',
  'Home Office',
  'Payroll & Benefits',
  'Loan Interest',
  'Non-Deductible Tax Payment',
  'Non-Taxable Inflow',
  'Operating Expense',
];

export const TAX_FLAG_DESCRIPTIONS: Record<TaxFlag, string> = {
  None: 'Non-deductible / Income / Internal Transfer / Principal',
  'Website & Cloud Hosting': '100% Deductible · Domains, hosting, CDN & cloud servers',
  'Software & SaaS': '100% Deductible · Business, CAD, and productivity software',
  'R&D Activity': '100% Deductible + IRC §41 Credit Candidate · Prototyping & engineering R&D',
  'Equipment / Section 179': 'Section 179 / Bonus Depreciation · Capital tools & machinery',
  'Materials & COGS': 'Cost of Goods Sold · Direct production parts & raw stock',
  'Contract Labor / 1099': '100% Deductible · Outside contractors (track for 1099-NEC)',
  'Advertising & Marketing': '100% Deductible · Digital ads, brand, trade shows',
  'Legal & Professional': '100% Deductible · Legal, CPA, tax & IP services',
  'Business Insurance': '100% Deductible · Liability, E&O, workers comp, cyber',
  'Bank & Merchant Fees': '100% Deductible · Card processing, ACH, wire & bank fees',
  'Business Meals (50%)': '50% Deductible · Client & travel business meals',
  'Travel Expense': '100% Deductible · Business airfare, hotel & transit',
  'Vehicle Expense': '100% Deductible · Fuel, fleet maintenance, tolls & parking',
  'Facilities & Rent': '100% Deductible · Commercial lease, shop & storage',
  'Home Office': 'Deductible · Workshop/home office utilities & internet',
  'Payroll & Benefits': '100% Deductible · Wages, benefits & payroll taxes',
  'Loan Interest': '100% Deductible · Business loan & LOC interest (excludes principal)',
  'Non-Deductible Tax Payment': 'Non-Deductible · Income tax or pass-through sales tax remittance',
  'Non-Taxable Inflow': 'Excluded from Taxable Revenue · Owner funding, loans, tax refunds, or non-taxable income (e.g., eBay personal sales)',
  'Operating Expense': '100% Deductible · General business overhead & shipping',
};

export function getCategoryDef(category: string): CorporateCategoryDef | undefined {
  return CORPORATE_CATEGORIES.find((c) => c.category.toLowerCase() === category.toLowerCase());
}

export function getDeductibleRatio(taxFlag: TaxFlag): number {
  if (
    taxFlag === 'None' ||
    taxFlag === 'Non-Deductible Tax Payment' ||
    taxFlag === 'Non-Taxable Inflow'
  ) {
    return 0;
  }
  if (taxFlag === 'Business Meals (50%)') return 0.5;
  return 1;
}

export function isBalanceSheetOrNonTaxableType(txType: TransactionType): boolean {
  return txType === 'Transfer' || txType === 'Equity' || txType === 'Liability' || txType === 'Refund';
}

export function canTypeBeTaxDeductible(txType: TransactionType): boolean {
  return txType === 'Expense' || txType === 'Asset';
}

export function normalizeTaxFlagForType(
  txType: TransactionType,
  requestedFlag: TaxFlag,
  requestedDeductible: boolean,
  amountCents?: number,
): { taxFlag: TaxFlag; isTaxDeductible: boolean } {
  if (txType === 'Transfer') {
    return { taxFlag: 'None', isTaxDeductible: false };
  }
  if (txType === 'Income') {
    return {
      taxFlag: requestedFlag === 'Non-Taxable Inflow' ? 'Non-Taxable Inflow' : 'None',
      isTaxDeductible: false,
    };
  }
  if (txType === 'Equity') {
    const isInflow = amountCents !== undefined ? amountCents > 0 : requestedFlag === 'Non-Taxable Inflow';
    return { taxFlag: isInflow ? 'Non-Taxable Inflow' : 'None', isTaxDeductible: false };
  }
  if (txType === 'Liability') {
    const isInflow = amountCents !== undefined ? amountCents > 0 : requestedFlag === 'Non-Taxable Inflow';
    return { taxFlag: isInflow ? 'Non-Taxable Inflow' : 'None', isTaxDeductible: false };
  }
  if (txType === 'Refund') {
    return {
      taxFlag: requestedFlag === 'Non-Taxable Inflow' ? 'Non-Taxable Inflow' : 'None',
      isTaxDeductible: false,
    };
  }
  if (requestedFlag === 'Non-Deductible Tax Payment' || requestedFlag === 'Non-Taxable Inflow' || requestedFlag === 'None') {
    return { taxFlag: requestedFlag, isTaxDeductible: false };
  }
  return { taxFlag: requestedFlag, isTaxDeductible: requestedDeductible };
}
