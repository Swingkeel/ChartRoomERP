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
    category: 'Owner Draw / Non-Deductible',
    defaultTaxFlag: 'None',
    defaultTxType: 'Transfer',
    isTaxDeductible: false,
    deductibleRatio: 0,
    taxLineHint: 'Non-deductible equity draw or tax payment',
  },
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
  'Operating Expense',
];

export const TAX_FLAG_DESCRIPTIONS: Record<TaxFlag, string> = {
  None: 'Non-deductible / Income / Internal Transfer',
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
  'Operating Expense': '100% Deductible · General business overhead & shipping',
};

export function getCategoryDef(category: string): CorporateCategoryDef | undefined {
  return CORPORATE_CATEGORIES.find((c) => c.category.toLowerCase() === category.toLowerCase());
}

export function getDeductibleRatio(taxFlag: TaxFlag): number {
  if (taxFlag === 'None') return 0;
  if (taxFlag === 'Business Meals (50%)') return 0.5;
  return 1;
}
