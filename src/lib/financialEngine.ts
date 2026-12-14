import type {
  Bill,
  FinancialAccount,
  FinancialStatements,
  Invoice,
  TaxFlag,
  Transaction,
  TransactionType,
} from '../shared/types.ts';

export function formatCurrency(cents: number): string {
  const dollars = cents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

export function formatCompactCurrency(cents: number): string {
  const dollars = cents / 100;
  if (Math.abs(dollars) >= 1000000) {
    return `$${(dollars / 1000000).toFixed(2)}M`;
  }
  if (Math.abs(dollars) >= 1000) {
    return `$${(dollars / 1000).toFixed(1)}k`;
  }
  return formatCurrency(cents);
}

export function computeFinancialStatements(
  accounts: FinancialAccount[],
  transactions: Transaction[],
  invoices: Invoice[],
  bills: Bill[],
): FinancialStatements {
  let revenueCents = 0;
  let cogsCents = 0;
  let operatingExpensesCents = 0;
  let rdExpensesCents = 0;
  let equipmentPurchasesCents = 0;

  const categoryMap = new Map<string, { amountCents: number; type: TransactionType }>();

  for (const tx of transactions) {
    if (tx.txType === 'Transfer') continue;

    if (tx.txType === 'Income') {
      const amt = Math.abs(tx.amountCents);
      revenueCents += amt;
      const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Income' };
      existing.amountCents += amt;
      categoryMap.set(tx.category, existing);
    } else if (tx.txType === 'Asset') {
      const amt = Math.abs(tx.amountCents);
      equipmentPurchasesCents += amt;
      const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Asset' };
      existing.amountCents += amt;
      categoryMap.set(tx.category, existing);
    } else if (tx.txType === 'Expense') {
      const amt = Math.abs(tx.amountCents);
      if (tx.taxFlag === 'Materials & COGS' || tx.category.toLowerCase().includes('materials')) {
        cogsCents += amt;
      } else if (tx.taxFlag === 'R&D Activity') {
        rdExpensesCents += amt;
      } else {
        operatingExpensesCents += amt;
      }
      const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Expense' };
      existing.amountCents += amt;
      categoryMap.set(tx.category, existing);
    }
  }

  const grossProfitCents = revenueCents - cogsCents;
  const totalExpensesCents = cogsCents + operatingExpensesCents + rdExpensesCents;
  const netIncomeCents = revenueCents - totalExpensesCents;

  const cashAndCheckingCents = accounts
    .filter((a) => a.accountType === 'Checking' || a.accountType === 'Savings')
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const accountsReceivableCents = invoices
    .filter((inv) => inv.status === 'Sent' || inv.status === 'Overdue')
    .reduce((sum, inv) => sum + inv.amountCents, 0);

  const equipmentAssetsFromAccounts = accounts
    .filter((a) => a.accountType === 'Asset')
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const equipmentAssetsCents = equipmentAssetsFromAccounts + equipmentPurchasesCents;
  const totalAssetsCents = cashAndCheckingCents + accountsReceivableCents + equipmentAssetsCents;

  const creditCardBalances = accounts
    .filter((a) => a.accountType === 'Credit Card' || a.accountType === 'Liability')
    .reduce((sum, a) => sum + Math.abs(a.balanceCents), 0);

  const openBillsCents = bills
    .filter((b) => b.status !== 'Paid')
    .reduce((sum, b) => sum + b.amountCents, 0);

  const creditCardAndPayablesCents = creditCardBalances + openBillsCents;
  const totalLiabilitiesCents = creditCardAndPayablesCents;
  const ownerEquityCents = totalAssetsCents - totalLiabilitiesCents;

  const operatingInflowCents = revenueCents;
  const operatingOutflowCents = totalExpensesCents;
  const netCashFlowCents = operatingInflowCents - operatingOutflowCents - equipmentPurchasesCents;

  // Estimate monthly burn across distinct months observed in expenses (min 1 month)
  const expenseMonths = new Set(
    transactions.filter((t) => t.txType === 'Expense').map((t) => t.txDate.slice(0, 7)),
  );
  const monthCount = Math.max(1, expenseMonths.size);
  const monthlyBurnCents = Math.round(totalExpensesCents / monthCount);
  const monthlyNetCents = Math.round((operatingInflowCents - totalExpensesCents) / monthCount);

  let runwayMonths: number | null = null;
  if (monthlyNetCents < 0) {
    runwayMonths = Number((cashAndCheckingCents / Math.abs(monthlyNetCents)).toFixed(1));
  }

  // Tax Optimization Summary
  const flagMap = new Map<TaxFlag, { amountCents: number; count: number }>();
  let totalDeductibleCents = 0;
  let rdQualifiedCents = 0;
  let section179EquipmentCents = 0;
  let travelAndVehicleCents = 0;
  let homeOfficeCents = 0;
  let flaggedCount = 0;

  for (const tx of transactions) {
    if (!tx.isTaxDeductible || tx.txType === 'Income' || tx.txType === 'Transfer') continue;
    const amt = Math.abs(tx.amountCents);
    totalDeductibleCents += amt;
    if (tx.taxFlag !== 'None') {
      flaggedCount += 1;
      const prev = flagMap.get(tx.taxFlag) ?? { amountCents: 0, count: 0 };
      prev.amountCents += amt;
      prev.count += 1;
      flagMap.set(tx.taxFlag, prev);
    }
    if (tx.taxFlag === 'R&D Activity') rdQualifiedCents += amt;
    if (tx.taxFlag === 'Equipment / Section 179') section179EquipmentCents += amt;
    if (tx.taxFlag === 'Travel Expense' || tx.taxFlag === 'Vehicle Expense') travelAndVehicleCents += amt;
    if (tx.taxFlag === 'Home Office') homeOfficeCents += amt;
  }

  return {
    pnl: {
      revenueCents,
      cogsCents,
      grossProfitCents,
      operatingExpensesCents,
      rdExpensesCents,
      netIncomeCents,
      categoryBreakdown: Array.from(categoryMap.entries())
        .map(([category, info]) => ({ category, amountCents: info.amountCents, type: info.type }))
        .sort((a, b) => b.amountCents - a.amountCents),
    },
    balanceSheet: {
      cashAndCheckingCents,
      accountsReceivableCents,
      equipmentAssetsCents,
      totalAssetsCents,
      creditCardAndPayablesCents,
      totalLiabilitiesCents,
      ownerEquityCents,
    },
    cashFlow: {
      operatingInflowCents,
      operatingOutflowCents,
      equipmentPurchasesCents,
      netCashFlowCents,
      monthlyBurnCents,
      runwayMonths,
    },
    taxSummary: {
      totalDeductibleCents,
      rdQualifiedCents,
      section179EquipmentCents,
      travelAndVehicleCents,
      homeOfficeCents,
      flaggedCount,
      byFlag: Array.from(flagMap.entries())
        .map(([flag, stats]) => ({ flag, amountCents: stats.amountCents, count: stats.count }))
        .sort((a, b) => b.amountCents - a.amountCents),
    },
  };
}
