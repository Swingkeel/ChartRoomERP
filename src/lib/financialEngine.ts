import type {
  Bill,
  FinancialAccount,
  FinancialStatements,
  Invoice,
  TaxFlag,
  Transaction,
  TransactionType,
} from '../shared/types.ts';
import { getDeductibleRatio } from './taxCategories.ts';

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
  let websiteAndSoftwareCents = 0;
  let marketingExpensesCents = 0;
  let payrollAndContractorCents = 0;
  let facilitiesAndOverheadCents = 0;
  let loanInterestCents = 0;
  let refundOffsetsCents = 0;
  let taxRefundsCents = 0;
  let nonDeductibleTaxesCents = 0;
  let transfersExcludedCents = 0;
  let transfersExcludedCount = 0;
  let nonTaxableInflowsCents = 0;
  let nonTaxableInflowsCount = 0;
  let equipmentPurchasesCents = 0;
  let ownerContributionsCents = 0;
  let ownerDrawsCents = 0;
  let loanProceedsCents = 0;
  let loanPrincipalCents = 0;
  let needsReviewCount = 0;
  let verifyCount = 0;

  const categoryMap = new Map<string, { amountCents: number; type: TransactionType }>();

  for (const tx of transactions) {
    if (tx.reviewStatus === 'needs_review') {
      needsReviewCount += 1;
    } else if (tx.reviewStatus !== 'verified' && tx.confidenceLevel === 'medium') {
      verifyCount += 1;
    }

    if (tx.txType === 'Transfer') {
      transfersExcludedCents += Math.abs(tx.amountCents);
      transfersExcludedCount += 1;
      continue;
    }

    if (tx.txType === 'Equity') {
      const amt = Math.abs(tx.amountCents);
      if (tx.amountCents >= 0) {
        ownerContributionsCents += amt;
        nonTaxableInflowsCents += amt;
        nonTaxableInflowsCount += 1;
      } else {
        ownerDrawsCents += amt;
      }
      continue;
    }

    if (tx.txType === 'Liability') {
      const amt = Math.abs(tx.amountCents);
      if (tx.amountCents >= 0) {
        loanProceedsCents += amt;
        nonTaxableInflowsCents += amt;
        nonTaxableInflowsCount += 1;
      } else {
        loanPrincipalCents += amt;
      }
      continue;
    }

    if (tx.txType === 'Refund') {
      const amt = Math.abs(tx.amountCents);
      if (tx.taxFlag === 'Non-Taxable Inflow' || tx.category.toLowerCase().includes('tax refund')) {
        taxRefundsCents += amt;
        nonTaxableInflowsCents += amt;
        nonTaxableInflowsCount += 1;
      } else {
        refundOffsetsCents += amt;
        const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Refund' };
        existing.amountCents += amt;
        categoryMap.set(tx.category, existing);
      }
      continue;
    }

    if (tx.txType === 'Income') {
      const amt = Math.abs(tx.amountCents);
      if (tx.taxFlag === 'Non-Taxable Inflow' || tx.category.toLowerCase() === 'non-taxable income') {
        nonTaxableInflowsCents += amt;
        nonTaxableInflowsCount += 1;
      } else {
        revenueCents += amt;
        const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Income' };
        existing.amountCents += amt;
        categoryMap.set(tx.category, existing);
      }
    } else if (tx.txType === 'Asset') {
      const amt = Math.abs(tx.amountCents);
      equipmentPurchasesCents += amt;
      const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Asset' };
      existing.amountCents += amt;
      categoryMap.set(tx.category, existing);
    } else if (tx.txType === 'Expense') {
      const amt = Math.abs(tx.amountCents);
      if (tx.taxFlag === 'Non-Deductible Tax Payment') {
        nonDeductibleTaxesCents += amt;
      } else if (tx.taxFlag === 'Materials & COGS' || tx.category.toLowerCase().includes('materials')) {
        cogsCents += amt;
      } else if (tx.taxFlag === 'R&D Activity') {
        rdExpensesCents += amt;
      } else {
        operatingExpensesCents += amt;
        if (tx.taxFlag === 'Website & Cloud Hosting' || tx.taxFlag === 'Software & SaaS') {
          websiteAndSoftwareCents += amt;
        } else if (tx.taxFlag === 'Advertising & Marketing') {
          marketingExpensesCents += amt;
        } else if (tx.taxFlag === 'Contract Labor / 1099' || tx.taxFlag === 'Payroll & Benefits') {
          payrollAndContractorCents += amt;
        } else if (tx.taxFlag === 'Loan Interest') {
          loanInterestCents += amt;
        } else {
          facilitiesAndOverheadCents += amt;
        }
      }
      const existing = categoryMap.get(tx.category) ?? { amountCents: 0, type: 'Expense' };
      existing.amountCents += amt;
      categoryMap.set(tx.category, existing);
    }
  }

  const grossProfitCents = revenueCents - cogsCents;
  const netOperatingExpensesCents = Math.max(0, operatingExpensesCents - refundOffsetsCents);
  const totalDeductibleOperatingAndRdCents = Math.max(
    0,
    cogsCents + operatingExpensesCents + rdExpensesCents - refundOffsetsCents,
  );
  const netIncomeCents = revenueCents - totalDeductibleOperatingAndRdCents - nonDeductibleTaxesCents;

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
  const loansPayableCents = Math.max(0, loanProceedsCents - loanPrincipalCents);
  const totalLiabilitiesCents = creditCardAndPayablesCents + loansPayableCents;
  const ownerEquityCents = totalAssetsCents - totalLiabilitiesCents;

  const operatingInflowCents = revenueCents + refundOffsetsCents + taxRefundsCents;
  const operatingOutflowCents = cogsCents + operatingExpensesCents + rdExpensesCents + nonDeductibleTaxesCents;
  const financingCashFlowCents =
    ownerContributionsCents + loanProceedsCents - ownerDrawsCents - loanPrincipalCents;
  const netCashFlowCents =
    operatingInflowCents - operatingOutflowCents - equipmentPurchasesCents + financingCashFlowCents;

  const expenseMonths = new Set(
    transactions.filter((t) => t.txType === 'Expense').map((t) => t.txDate.slice(0, 7)),
  );
  const monthCount = Math.max(1, expenseMonths.size);
  const monthlyBurnCents = Math.round(totalDeductibleOperatingAndRdCents / monthCount);
  const monthlyNetCents = Math.round(
    (revenueCents - totalDeductibleOperatingAndRdCents - nonDeductibleTaxesCents) / monthCount,
  );

  let runwayMonths: number | null = null;
  if (monthlyNetCents < 0) {
    runwayMonths = Number((cashAndCheckingCents / Math.abs(monthlyNetCents)).toFixed(1));
  }

  // Tax Optimization Summary
  const flagMap = new Map<TaxFlag, { amountCents: number; deductibleCents: number; count: number }>();
  let totalDeductibleCents = 0;
  let rdQualifiedCents = 0;
  let section179EquipmentCents = 0;
  let websiteAndCloudCents = 0;
  let contractLabor1099Cents = 0;
  let mealsDeductibleCents = 0;
  let professionalAndInsuranceCents = 0;
  let travelAndVehicleCents = 0;
  let homeOfficeCents = 0;
  let flaggedCount = 0;

  for (const tx of transactions) {
    if (!tx.isTaxDeductible || (tx.txType !== 'Expense' && tx.txType !== 'Asset')) continue;
    const rawAmt = Math.abs(tx.amountCents);
    const ratio = getDeductibleRatio(tx.taxFlag);
    if (ratio <= 0) continue;
    const dedAmt = Math.round(rawAmt * ratio);
    totalDeductibleCents += dedAmt;

    if (tx.taxFlag !== 'None') {
      flaggedCount += 1;
      const prev = flagMap.get(tx.taxFlag) ?? { amountCents: 0, deductibleCents: 0, count: 0 };
      prev.amountCents += rawAmt;
      prev.deductibleCents += dedAmt;
      prev.count += 1;
      flagMap.set(tx.taxFlag, prev);
    }

    if (tx.taxFlag === 'R&D Activity') rdQualifiedCents += dedAmt;
    if (tx.taxFlag === 'Equipment / Section 179') section179EquipmentCents += dedAmt;
    if (tx.taxFlag === 'Website & Cloud Hosting' || tx.taxFlag === 'Software & SaaS') {
      websiteAndCloudCents += dedAmt;
    }
    if (tx.taxFlag === 'Contract Labor / 1099') contractLabor1099Cents += dedAmt;
    if (tx.taxFlag === 'Business Meals (50%)') mealsDeductibleCents += dedAmt;
    if (tx.taxFlag === 'Legal & Professional' || tx.taxFlag === 'Business Insurance') {
      professionalAndInsuranceCents += dedAmt;
    }
    if (tx.taxFlag === 'Travel Expense' || tx.taxFlag === 'Vehicle Expense') {
      travelAndVehicleCents += dedAmt;
    }
    if (tx.taxFlag === 'Home Office' || tx.taxFlag === 'Facilities & Rent') {
      homeOfficeCents += dedAmt;
    }
  }

  return {
    pnl: {
      revenueCents,
      cogsCents,
      grossProfitCents,
      operatingExpensesCents: netOperatingExpensesCents,
      rdExpensesCents,
      websiteAndSoftwareCents,
      marketingExpensesCents,
      payrollAndContractorCents,
      facilitiesAndOverheadCents,
      loanInterestCents,
      refundOffsetsCents,
      nonDeductibleTaxesCents,
      transfersExcludedCents,
      transfersExcludedCount,
      nonTaxableInflowsCents,
      nonTaxableInflowsCount,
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
      loansPayableCents,
      totalLiabilitiesCents,
      ownerContributionsCents,
      ownerDrawsCents,
      ownerEquityCents,
    },
    cashFlow: {
      operatingInflowCents,
      operatingOutflowCents,
      equipmentPurchasesCents,
      financingCashFlowCents,
      netCashFlowCents,
      monthlyBurnCents,
      runwayMonths,
    },
    taxSummary: {
      totalDeductibleCents,
      rdQualifiedCents,
      section179EquipmentCents,
      websiteAndCloudCents,
      contractLabor1099Cents,
      mealsDeductibleCents,
      professionalAndInsuranceCents,
      travelAndVehicleCents,
      homeOfficeCents,
      nonTaxableEquityCents: ownerContributionsCents,
      nonTaxableLoansCents: loanProceedsCents,
      taxRefundsCents,
      nonDeductibleTaxesCents,
      ownerDrawsCents,
      loanPrincipalCents,
      refundOffsetsCents,
      needsReviewCount,
      verifyCount,
      flaggedCount,
      byFlag: Array.from(flagMap.entries())
        .map(([flag, stats]) => ({
          flag,
          amountCents: stats.amountCents,
          deductibleCents: stats.deductibleCents,
          count: stats.count,
        }))
        .sort((a, b) => b.deductibleCents - a.deductibleCents),
    },
  };
}
