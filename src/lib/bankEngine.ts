import type {
  CategorizationRule,
  FinancialAccount,
  ParsedBankRow,
  Project,
  TaxFlag,
  Transaction,
  TransactionType,
} from '../shared/types.ts';
import { getDeductibleRatio } from './taxCategories.ts';

export interface RawBankRow {
  txDate: string;
  rawDescription: string;
  amountCents: number;
  externalFitId?: string | null;
  bankTransactionType?: string | null;
}

export interface OfxParseResult {
  accountHintLast4: string | null;
  accountHintType: FinancialAccount['accountType'] | null;
  rows: RawBankRow[];
}

export interface PreviewBankOptions {
  targetAccountId?: string | null;
  accounts?: FinancialAccount[];
  invertSigns?: boolean;
}

/**
 * RFC-4180 CSV line splitter supporting quoted fields and escaped quotes.
 */
export function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function normalizeDateString(input: string): string {
  const cleaned = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return cleaned;
  }
  // OFX date format e.g. 20250314120000 or 20250314
  const ofxMatch = cleaned.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofxMatch) {
    return `${ofxMatch[1]}-${ofxMatch[2]}-${ofxMatch[3]}`;
  }
  const slashMatch = cleaned.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashMatch) {
    const month = slashMatch[1].padStart(2, '0');
    const day = slashMatch[2].padStart(2, '0');
    let year = slashMatch[3];
    if (year.length === 2) {
      year = Number(year) > 50 ? `19${year}` : `20${year}`;
    }
    return `${year}-${month}-${day}`;
  }
  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function parseMoneyToCents(input: string): number {
  const cleaned = input.trim();
  if (!cleaned) return 0;
  const isParenNeg = cleaned.startsWith('(') && cleaned.endsWith(')');
  const numericStr = cleaned.replace(/[^0-9.-]/g, '');
  const val = Number.parseFloat(numericStr);
  if (Number.isNaN(val)) return 0;
  const cents = Math.round(val * 100);
  return isParenNeg ? -Math.abs(cents) : cents;
}

export function parseBankCsv(csvText: string): RawBankRow[] {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex(
    (h) =>
      ['date', 'post date', 'posting date', 'transaction date', 'tx_date'].includes(h) ||
      h.includes('date'),
  );
  const nameIdx = headers.findIndex((h) => h === 'name' || h === 'payee' || h === 'merchant');
  const memoIdx = headers.findIndex((h) => h === 'memo' || h === 'details');
  const descIdx = headers.findIndex((h) =>
    ['description', 'memo', 'payee', 'merchant', 'name', 'details'].some((k) => h.includes(k)),
  );
  const txTypeIdx = headers.findIndex((h) => h === 'transaction' || h === 'type' || h === 'tx type');
  const amountIdx = headers.findIndex((h) => h === 'amount' || h.includes('amount'));
  const debitIdx = headers.findIndex((h) => h === 'debit' || h.includes('withdrawal') || h.includes('debit'));
  const creditIdx = headers.findIndex((h) => h === 'credit' || h.includes('deposit') || h.includes('credit'));

  if (dateIdx === -1 || descIdx === -1 || (amountIdx === -1 && debitIdx === -1 && creditIdx === -1)) {
    throw new Error('CSV must include Date, Description (or Name/Memo), and Amount (or Debit/Credit) columns.');
  }

  const rows: RawBankRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;
    const rawDate = cols[dateIdx] ?? '';
    const primaryDesc = (nameIdx !== -1 ? cols[nameIdx] : cols[descIdx]) ?? '';
    const extraMemo = memoIdx !== -1 && memoIdx !== nameIdx ? cols[memoIdx] ?? '' : '';
    const rawDescription =
      extraMemo && extraMemo.trim() && !primaryDesc.toLowerCase().includes(extraMemo.trim().toLowerCase())
        ? `${primaryDesc.trim()} ${extraMemo.trim()}`.trim()
        : (cols[descIdx] ?? primaryDesc).trim();

    if (!rawDescription) continue;

    const bankTxType = txTypeIdx !== -1 ? (cols[txTypeIdx] ?? '').trim() : null;
    let amountCents = 0;

    if (amountIdx !== -1) {
      amountCents = parseMoneyToCents(cols[amountIdx] ?? '0');
      // Some bank CSV exports put unsigned amounts alongside a Transaction=DEBIT/CREDIT column
      if (amountCents > 0 && bankTxType && /^(debit|withdrawal|sale|fee|charge)$/i.test(bankTxType)) {
        amountCents = -amountCents;
      }
    } else {
      const debit = debitIdx !== -1 ? Math.abs(parseMoneyToCents(cols[debitIdx] ?? '0')) : 0;
      const credit = creditIdx !== -1 ? Math.abs(parseMoneyToCents(cols[creditIdx] ?? '0')) : 0;
      amountCents = credit > 0 ? credit : -debit;
    }

    rows.push({
      txDate: normalizeDateString(rawDate),
      rawDescription,
      amountCents,
      bankTransactionType: bankTxType,
    });
  }
  return rows;
}

function readOfxTag(block: string, tag: string): string {
  const xmlRegex = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i');
  const xmlMatch = block.match(xmlRegex);
  if (xmlMatch) return xmlMatch[1].trim();
  const sgmlRegex = new RegExp(`<${tag}>([^\\r\\n<]+)`, 'i');
  const sgmlMatch = block.match(sgmlRegex);
  return sgmlMatch ? sgmlMatch[1].trim() : '';
}

/**
 * Self-hosted parser for OFX v1 (SGML) and OFX v2 (XML) bank/credit card files (.ofx, .qfx).
 */
export function parseOfxOrQfx(content: string): OfxParseResult {
  const clean = content.replace(/^\uFEFF/, '');
  const isCreditCard = /<CCACCTFROM>/i.test(clean) || /<CCSTMTTRNRS>/i.test(clean);
  const acctId = readOfxTag(clean, 'ACCTID');
  const acctTypeRaw = readOfxTag(clean, 'ACCTTYPE').toUpperCase();

  let accountHintType: FinancialAccount['accountType'] | null = null;
  if (isCreditCard) {
    accountHintType = 'Credit Card';
  } else if (acctTypeRaw === 'SAVINGS') {
    accountHintType = 'Savings';
  } else if (acctTypeRaw === 'CHECKING') {
    accountHintType = 'Checking';
  }

  const acctDigits = acctId.replace(/\D/g, '');
  const accountHintLast4 = acctDigits.length >= 4 ? acctDigits.slice(-4) : null;

  const chunks = clean.split(/<STMTTRN>/i).slice(1);
  if (chunks.length === 0) {
    throw new Error('No transactions (<STMTTRN>) found in OFX/QFX statement.');
  }

  const rows: RawBankRow[] = [];
  for (const rawChunk of chunks) {
    const block = rawChunk.split(/<\/STMTTRN>/i)[0] ?? rawChunk;
    const dtPosted = readOfxTag(block, 'DTPOSTED');
    const trnAmt = readOfxTag(block, 'TRNAMT');
    const trnType = readOfxTag(block, 'TRNTYPE');
    const fitId = readOfxTag(block, 'FITID');
    const name = readOfxTag(block, 'NAME');
    const memo = readOfxTag(block, 'MEMO');

    const descParts = [name, memo].filter((s, idx, arr) => s && (idx === 0 || !arr[0].toLowerCase().includes(s.toLowerCase())));
    const rawDescription = descParts.join(' - ').trim() || trnType || 'OFX Transaction';
    let amountCents = parseMoneyToCents(trnAmt);
    if (amountCents > 0 && /^(DEBIT|PAYMENT|POS|CHECK|FEE|ATM)$/i.test(trnType) && !isCreditCard) {
      // Preserve signed OFX convention; only convert if explicitly unsigned debit in checking
      amountCents = trnAmt.trim().startsWith('-') ? amountCents : amountCents;
    }

    rows.push({
      txDate: normalizeDateString(dtPosted),
      rawDescription,
      amountCents,
      externalFitId: fitId || null,
      bankTransactionType: trnType || null,
    });
  }

  return {
    accountHintLast4,
    accountHintType,
    rows,
  };
}

export function detectLikelyInvertedCreditCardSigns(
  rawRows: RawBankRow[],
  accountType?: FinancialAccount['accountType'],
): boolean {
  if (accountType !== 'Credit Card' || rawRows.length === 0) return false;
  const nonZero = rawRows.filter((r) => r.amountCents !== 0);
  if (nonZero.length === 0) return false;
  const paymentLike = nonZero.filter((r) => isCreditCardPaymentDescription(r.rawDescription));
  const purchaseLike = nonZero.filter((r) => !isCreditCardPaymentDescription(r.rawDescription));
  if (purchaseLike.length > 0) {
    const positivePurchases = purchaseLike.filter((r) => r.amountCents > 0).length;
    const negativePayments = paymentLike.filter((r) => r.amountCents < 0).length;
    if (positivePurchases / purchaseLike.length >= 0.65 && (paymentLike.length === 0 || negativePayments > 0)) {
      return true;
    }
  }
  return false;
}

export function isCreditCardPaymentDescription(description: string): boolean {
  return /\b(autopay|auto\s*pay|online\s*pmt|online\s*payment|web\s*payment|epayment|e-payment|cardmember\s*serv|credit\s*card\s*(pmt|payment|payoff)|bankcard\s*pmt|us\s*bank\s*(cc|card|visa|mastercard)|chase\s*card|amex\s*epayment|citi\s*card\s*payment|discover\s*e-payment|payment\s*-?\s*thank\s*you|payment\s*received|thank\s*you\s*-\s*payment)\b/i.test(
    description,
  );
}

export function isInternalTransferDescription(description: string, bankTxType?: string | null): boolean {
  if (bankTxType && /^(xfer|transfer|intxfer)$/i.test(bankTxType.trim())) return true;
  return /\b(internal\s*transfer|acct\s*xfer|account\s*transfer|xfer\s*(to|from)|transfer\s*(to|from)|online\s*transfer|ach\s*transfer\s*internal)\b/i.test(
    description,
  );
}

export function normalizeVendorName(rawDescription: string): string {
  let clean = rawDescription
    .replace(/^(SQ\s*\*|TST\s*\*|PAYPAL\s*\*|ACH\s+DEBIT\s+|ACH\s+CREDIT\s+|POS\s+PURCHASE\s+|DEBIT\s+CARD\s+PURCHASE\s+|CHECKCARD\s+\d+\s+)/i, '')
    .replace(/\b(REF|AUTH|ID|CONF|TRACE)#?\s*[A-Z0-9-]+/gi, '')
    .replace(/#\d+/g, '')
    .replace(/\b\d{4,}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!clean) clean = rawDescription.trim();

  const knownMap: Array<[RegExp, string]> = [
    [/mcmaster/i, 'McMaster-Carr'],
    [/digikey|digi-key/i, 'Digi-Key Electronics'],
    [/mouser/i, 'Mouser Electronics'],
    [/misumi/i, 'Misumi USA'],
    [/sendcutsend/i, 'SendCutSend'],
    [/protolabs/i, 'Protolabs'],
    [/jlcpcb/i, 'JLCPCB'],
    [/xometry/i, 'Xometry'],
    [/bluerobotics|blue robotics/i, 'Blue Robotics'],
    [/subconn|macartney/i, 'MacArtney / SubConn'],
    [/solidworks|dassault/i, 'Dassault SolidWorks'],
    [/onshape|ptc/i, 'Onshape / PTC'],
    [/altium/i, 'Altium Designer'],
    [/godaddy/i, 'GoDaddy'],
    [/namecheap/i, 'Namecheap'],
    [/cloudflare/i, 'Cloudflare'],
    [/digitalocean/i, 'DigitalOcean'],
    [/vercel/i, 'Vercel'],
    [/netlify/i, 'Netlify'],
    [/squarespace/i, 'Squarespace'],
    [/shopify/i, 'Shopify'],
    [/webflow/i, 'Webflow'],
    [/bluehost/i, 'Bluehost'],
    [/wp\s*engine/i, 'WP Engine'],
    [/aws|amazon web services/i, 'Amazon Web Services'],
    [/hetzner/i, 'Hetzner Cloud'],
    [/google\s*cloud|gcp/i, 'Google Cloud'],
    [/github/i, 'GitHub'],
    [/adobe/i, 'Adobe'],
    [/quickbooks|intuit/i, 'Intuit QuickBooks'],
    [/google\s*ads|adwords/i, 'Google Ads'],
    [/meta\s*ads|facebook\s*ads/i, 'Meta Ads'],
    [/fedex/i, 'FedEx'],
    [/\bups\b|united parcel/i, 'UPS'],
    [/usps|postal/i, 'USPS'],
    [/delta air|united air|alaska air|southwest air/i, 'Airline Travel'],
    [/marriott|hilton|hyatt|airbnb/i, 'Lodging & Travel'],
    [/chevron|shell|exxon|arco/i, 'Fuel / Vehicle'],
    [/comcast|xfinity|starlink|verizon|at&t|t-mobile/i, 'Internet & Telecom'],
  ];

  for (const [pattern, name] of knownMap) {
    if (pattern.test(clean)) return name;
  }

  return clean
    .split(' ')
    .slice(0, 4)
    .map((word) => (word.length > 2 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word))
    .join(' ');
}

export function computeTxDedupeHash(
  txDate: string,
  amountCents: number,
  rawDescription: string,
  accountId?: string | null,
  externalFitId?: string | null,
): string {
  const scope = externalFitId
    ? `fit:${externalFitId.trim()}|acc:${accountId ?? ''}`
    : `${txDate}|${amountCents}|${rawDescription.trim().toLowerCase().replace(/\s+/g, ' ')}${accountId ? `|acc:${accountId}` : ''}`;
  let hash = 2166136261;
  for (let i = 0; i < scope.length; i += 1) {
    hash ^= scope.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tx_${(hash >>> 0).toString(16)}`;
}

function daysBetweenDates(dateA: string, dateB: string): number {
  const a = new Date(`${dateA.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${dateB.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.round(Math.abs(a - b) / (24 * 60 * 60 * 1000));
}

export function findCrossAccountTransferPartner(
  row: { txDate: string; amountCents: number; rawDescription: string; bankTransactionType?: string | null },
  targetAccountId: string | null | undefined,
  existingTransactions: Transaction[],
  accounts: FinancialAccount[],
): Transaction | null {
  if (!targetAccountId || row.amountCents === 0) return null;
  const targetAccount = accounts.find((a) => a.id === targetAccountId);
  const absAmount = Math.abs(row.amountCents);
  const accountsById = new Map(accounts.map((a) => [a.id, a]));

  const candidates = existingTransactions.filter((tx) => {
    if (!tx.accountId || tx.accountId === targetAccountId) return false;
    if (tx.transferPairId) return false;
    const oppositeSign = (row.amountCents < 0 && tx.amountCents > 0) || (row.amountCents > 0 && tx.amountCents < 0);
    if (!oppositeSign) return false;
    if (Math.abs(tx.amountCents) !== absAmount) return false;
    return daysBetweenDates(row.txDate, tx.txDate) <= 5;
  });

  if (candidates.length === 0) return null;

  const prioritized = candidates.find((tx) => {
    const otherAcc = tx.accountId ? accountsById.get(tx.accountId) : undefined;
    const cardPair =
      targetAccount?.accountType === 'Credit Card' ||
      otherAcc?.accountType === 'Credit Card' ||
      isCreditCardPaymentDescription(row.rawDescription) ||
      isCreditCardPaymentDescription(tx.rawDescription);
    const xferCue =
      isInternalTransferDescription(row.rawDescription, row.bankTransactionType) ||
      isInternalTransferDescription(tx.rawDescription);
    return cardPair || xferCue;
  });

  return prioritized ?? candidates[0] ?? null;
}

export function matchesCategorizationRule(
  rule: CategorizationRule,
  rawDescription: string,
  vendorName: string,
  amountCents: number,
  accountId?: string | null,
): boolean {
  if (!rule.isActive) return false;
  if (rule.accountId && accountId !== rule.accountId) return false;

  if (rule.direction === 'inflow' && amountCents <= 0) return false;
  if (rule.direction === 'outflow' && amountCents >= 0) return false;

  const absAmount = Math.abs(amountCents);
  if (rule.minAmountCents != null && absAmount < rule.minAmountCents) return false;
  if (rule.maxAmountCents != null && absAmount > rule.maxAmountCents) return false;

  const pattern = rule.vendorPattern.trim();
  if (!pattern) return false;

  const descLower = rawDescription.toLowerCase();
  const vendorLower = vendorName.toLowerCase();
  const patLower = pattern.toLowerCase();
  const mode = rule.matchMode ?? 'contains';

  if (mode === 'exact') {
    return descLower === patLower || vendorLower === patLower;
  }
  if (mode === 'startsWith') {
    return descLower.startsWith(patLower) || vendorLower.startsWith(patLower);
  }
  if (mode === 'regex') {
    try {
      const re = new RegExp(pattern, 'i');
      return re.test(rawDescription) || re.test(vendorName);
    } catch {
      return descLower.includes(patLower) || vendorLower.includes(patLower);
    }
  }
  return descLower.includes(patLower) || vendorLower.includes(patLower);
}

interface HeuristicClassification {
  category: string;
  txType: TransactionType;
  isTaxDeductible: boolean;
  taxFlag: TaxFlag;
  reason: string;
}

export function classifyByHeuristics(
  rawDescription: string,
  vendorName: string,
  amountCents: number,
  bankTransactionType?: string | null,
): HeuristicClassification {
  const text = `${rawDescription} ${vendorName}`.toLowerCase();

  // 1. Check transfers and credit card payments FIRST in BOTH directions!
  if (isCreditCardPaymentDescription(text)) {
    return {
      category: 'Credit Card Payment',
      txType: 'Transfer',
      isTaxDeductible: false,
      taxFlag: 'None',
      reason:
        amountCents < 0
          ? 'Credit card payment outflow (non-expense transfer)'
          : 'Credit card payment credit (non-income transfer)',
    };
  }

  if (isInternalTransferDescription(text, bankTransactionType)) {
    return {
      category: 'Internal Transfer',
      txType: 'Transfer',
      isTaxDeductible: false,
      taxFlag: 'None',
      reason: 'Internal inter-account transfer keyword detected',
    };
  }

  if (amountCents > 0) {
    if (/refund|rebate|cashback|credit\s*adj/i.test(text)) {
      return {
        category: 'Other Income & Interest',
        txType: 'Income',
        isTaxDeductible: false,
        taxFlag: 'None',
        reason: 'Vendor refund or statement credit',
      };
    }
    return {
      category: /consulting|engineering|milestone|invoice|ach|wire|deposit/i.test(text)
        ? 'Engineering & Product Revenue'
        : 'Client Payment',
      txType: 'Income',
      isTaxDeductible: false,
      taxFlag: 'None',
      reason: 'Incoming credit deposit',
    };
  }

  const absCents = Math.abs(amountCents);

  // 2. Website, Domains & Cloud Hosting (checked before generic software/operating)
  if (
    /godaddy|namecheap|cloudflare|porkbun|gandi|ionos|dreamhost|bluehost|hostinger|hostgator|siteground|wp\s*engine|kinsta|vercel|netlify|render\.com|railway|fly\.io|heroku|digitalocean|linode|vultr|hetzner|aws|amazon web services|google\s*cloud|azure|squarespace|webflow|wix\.com|shopify|web\s*host|domain\s*reg/i.test(
      text,
    )
  ) {
    return {
      category: 'Website, Domains & Cloud Hosting',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Website & Cloud Hosting',
      reason: 'Website hosting, domain, or cloud infrastructure provider',
    };
  }

  // 3. Engineering & Business Software / SaaS
  if (
    /solidworks|altium|onshape|autodesk|ansys|github|gitlab|atlassian|jira|linear|figma|adobe|microsoft\s*365|office\s*365|google\s*workspace|slack|notion|zoom|dropbox|1password|quickbooks|xero|jetbrains|openai|anthropic|saas|software/i.test(
      text,
    )
  ) {
    return {
      category: 'Software & SaaS Subscriptions',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Software & SaaS',
      reason: 'Software, CAD/EDA, or business SaaS subscription',
    };
  }

  // 4. R&D Prototyping & Electronics (§41 / §174)
  if (/digikey|mouser|newark|arrow|jlcpcb|pcbway|oshpark|bluerobotics|subconn|macartney|sapphire|optics/i.test(text)) {
    return {
      category: 'Subsea & Electronics R&D',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'R&D Activity',
      reason: 'Electronics/subsea prototyping vendor pattern (§41 R&D)',
    };
  }
  if (/xometry|protolabs|sendcutsend|machine shop|cnc|anodiz/i.test(text)) {
    return {
      category: 'Custom Machining & Fabrication',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'R&D Activity',
      reason: 'Fabrication and prototyping vendor pattern (§41 R&D)',
    };
  }

  // 5. Materials & COGS
  if (/mcmaster|misumi|grainger|fastenal|uline|onlinemetals|metalsupermarkets/i.test(text)) {
    return {
      category: 'Materials & Hardware',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Materials & COGS',
      reason: 'Direct materials & industrial hardware supplier (COGS)',
    };
  }

  // 6. Contract Labor / 1099
  if (/upwork|fiverr|toptal|freelanc|contractor|1099|consulting\s*llc/i.test(text)) {
    return {
      category: 'Contract Labor & 1099 Services',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Contract Labor / 1099',
      reason: 'Outside contractor service (1099-NEC tracked)',
    };
  }

  // 7. Advertising & Marketing
  if (/google\s*ads|adwords|meta\s*ads|facebook\s*ads|linkedin\s*ads|mailchimp|hubspot|vistaprint|marketing|advertis/i.test(text)) {
    return {
      category: 'Advertising & Marketing',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Advertising & Marketing',
      reason: 'Digital advertising, print, or marketing campaign',
    };
  }

  // 8. Legal, Accounting & Professional
  if (/legalzoom|cpa\b|accounting|tax\s*prep|attorney|law\s*firm|law\s*office|patent|trademark|uspto|registered\s*agent/i.test(text)) {
    return {
      category: 'Legal, Accounting & Professional',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Legal & Professional',
      reason: 'Legal, CPA, or intellectual property service',
    };
  }

  // 9. Business Insurance
  if (/hiscox|next\s*insurance|chubb|hartford|travelers|insurance|workers\s*comp|liability\s*pol/i.test(text)) {
    return {
      category: 'Business Insurance',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Business Insurance',
      reason: 'Commercial liability, E&O, or business insurance premium',
    };
  }

  // 10. Bank & Merchant Processing Fees
  if (/stripe\s*fee|paypal\s*fee|square\s*fee|wire\s*fee|ach\s*fee|monthly\s*service\s*fee|maintenance\s*fee|annual\s*fee|bank\s*fee|interest\s*charge|merchant\s*fee/i.test(text)) {
    return {
      category: 'Bank & Merchant Processing Fees',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Bank & Merchant Fees',
      reason: 'Banking, wire, or payment processing fee',
    };
  }

  // 11. Business Meals (50% Deductible)
  if (/restaurant|bistro|grill|steakhouse|cafe|coffee|starbucks|panera|chipotle|doordash|ubereats|grubhub|catering|diner|dinner|lunch|breakfast|client\s*meal|ruths?\s*chris|tavern/i.test(text)) {
    return {
      category: 'Business Meals (50% Deductible)',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Business Meals (50%)',
      reason: 'Business meal detected (50% statutory deduction limit)',
    };
  }

  // 12. Payroll & Benefits
  if (/gusto\s*payroll|adp\s*payroll|paychex|rippling|justworks|payroll|eftps|usataxpymt/i.test(text)) {
    return {
      category: 'Payroll, Benefits & Employer Taxes',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Payroll & Benefits',
      reason: 'Payroll, employee benefits, or employer tax remittance',
    };
  }

  // 13. Travel & Field Trials
  if (/airline|delta|united|alaska|american\s*air|southwest|jetblue|marriott|hilton|hyatt|airbnb|hotel|uber|lyft|rental car/i.test(text)) {
    return {
      category: 'Travel & Field Trials',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Travel Expense',
      reason: 'Travel/field deployment keyword detected',
    };
  }

  // 14. Vehicle & Fleet
  if (/chevron|shell|exxon|mobil|arco|fuel|gas\s*station|autozone|parking|toll|fastrak/i.test(text)) {
    return {
      category: 'Vehicle & Fleet Transport',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Vehicle Expense',
      reason: 'Vehicle/fuel/transport keyword detected',
    };
  }

  // 15. Facilities & Rent
  if (/\brent\b|lease|warehouse|public\s*storage|extra\s*space|wework|regus/i.test(text)) {
    return {
      category: 'Facilities, Rent & Warehouse',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Facilities & Rent',
      reason: 'Commercial facility lease or storage expense',
    };
  }

  // 16. Office & Connectivity
  if (/starlink|comcast|xfinity|verizon|at&t|t-mobile|spectrum|internet|electric|utilities|office/i.test(text)) {
    return {
      category: 'Office & Connectivity',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Home Office',
      reason: 'Workshop/home office connectivity or utility keyword detected',
    };
  }

  // 17. Shipping & Freight
  if (/fedex|\bups\b|usps|dhl|pirateship|shipstation|freight/i.test(text)) {
    return {
      category: 'Utilities & Shipping',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Operating Expense',
      reason: 'Freight, shipping, or parcel carrier',
    };
  }

  // 18. Section 179 Capital Equipment
  if (absCents >= 250000 || /oscilloscope|chamber|lathe|mill|3d printer|spectrometer|rigol|fluke/i.test(text)) {
    return {
      category: 'Shop & Lab Equipment',
      txType: 'Asset',
      isTaxDeductible: true,
      taxFlag: 'Equipment / Section 179',
      reason: 'Capital equipment / high-value tooling (>= $2,500 or lab gear)',
    };
  }

  return {
    category: 'General Operating',
    txType: 'Expense',
    isTaxDeductible: true,
    taxFlag: 'Operating Expense',
    reason: 'Default operating expense classification (review recommended)',
  };
}

export function previewBankTransactions(
  rawRows: RawBankRow[],
  rules: CategorizationRule[],
  existingTransactions: Transaction[],
  projects: Project[],
  options: PreviewBankOptions = {},
): ParsedBankRow[] {
  const targetAccountId = options.targetAccountId ?? null;
  const accounts = options.accounts ?? [];
  const invertSigns = Boolean(options.invertSigns);

  const existingHashes = new Set(
    existingTransactions.map(
      (t) => t.dedupeHash || computeTxDedupeHash(t.txDate, t.amountCents, t.rawDescription, t.accountId),
    ),
  );

  const vendorCounts = new Map<string, number>();
  for (const tx of existingTransactions) {
    const key = tx.vendorName.toLowerCase();
    vendorCounts.set(key, (vendorCounts.get(key) ?? 0) + 1);
  }
  for (const r of rawRows) {
    const key = normalizeVendorName(r.rawDescription).toLowerCase();
    vendorCounts.set(key, (vendorCounts.get(key) ?? 0) + 1);
  }

  const activeProjects = projects.filter((p) => p.status === 'Active' || p.status === 'In Review');
  const sortedRules = [...rules].sort(
    (a, b) => (b.priority ?? 100) - (a.priority ?? 100) || b.confidenceHits - a.confidenceHits,
  );
  const accountsById = new Map(accounts.map((a) => [a.id, a]));

  return rawRows.map((inputRow, idx) => {
    const amountCents = invertSigns && inputRow.amountCents !== 0 ? -inputRow.amountCents : inputRow.amountCents;
    const row = { ...inputRow, amountCents };
    const vendorName = normalizeVendorName(row.rawDescription);
    const dedupeHash = computeTxDedupeHash(
      row.txDate,
      row.amountCents,
      row.rawDescription,
      targetAccountId,
      row.externalFitId,
    );
    const isDuplicate = existingHashes.has(dedupeHash);

    const matchedProject = activeProjects.find(
      (p) =>
        row.rawDescription.toLowerCase().includes(p.code.toLowerCase()) ||
        row.rawDescription.toLowerCase().includes(p.name.toLowerCase().split(' ')[0]),
    );

    const isRecurring = (vendorCounts.get(vendorName.toLowerCase()) ?? 0) >= 2;

    // Step A: Cross-account transfer partner match (Checking <-> Credit Card / Savings)
    const partner = findCrossAccountTransferPartner(row, targetAccountId, existingTransactions, accounts);
    if (partner) {
      const partnerAccountName = partner.accountId ? accountsById.get(partner.accountId)?.name ?? 'Other Account' : 'Other Account';
      const targetAccType = targetAccountId ? accountsById.get(targetAccountId)?.accountType : undefined;
      const partnerAccType = partner.accountId ? accountsById.get(partner.accountId)?.accountType : undefined;
      const isCardTransfer =
        targetAccType === 'Credit Card' ||
        partnerAccType === 'Credit Card' ||
        isCreditCardPaymentDescription(row.rawDescription) ||
        isCreditCardPaymentDescription(partner.rawDescription);

      return {
        tempId: `preview_${idx}_${dedupeHash}`,
        txDate: row.txDate,
        rawDescription: row.rawDescription,
        vendorName: isCardTransfer ? 'Credit Card Payment' : vendorName,
        amountCents: row.amountCents,
        txType: 'Transfer',
        category: isCardTransfer ? 'Credit Card Payment' : 'Internal Transfer',
        isTaxDeductible: false,
        taxFlag: 'None',
        isRecurring,
        matchReason: `Linked transfer matching ${partnerAccountName} (${partner.txDate}) — excluded from expenses`,
        matchedRuleId: null,
        isDuplicate,
        suggestedProjectId: null,
        matchedTransferId: partner.id,
        matchedTransferSummary: `${partnerAccountName} · ${partner.txDate}`,
        externalFitId: row.externalFitId ?? null,
      };
    }

    // Step B: Custom & learned multi-condition rules
    const matchedRule = sortedRules.find((rule) =>
      matchesCategorizationRule(rule, row.rawDescription, vendorName, row.amountCents, targetAccountId),
    );

    if (matchedRule) {
      return {
        tempId: `preview_${idx}_${dedupeHash}`,
        txDate: row.txDate,
        rawDescription: row.rawDescription,
        vendorName: matchedRule.normalizedVendor,
        amountCents: row.amountCents,
        txType: matchedRule.txType,
        category: matchedRule.category,
        isTaxDeductible:
          matchedRule.txType === 'Transfer' || matchedRule.txType === 'Income'
            ? false
            : matchedRule.isTaxDeductible,
        taxFlag: matchedRule.txType === 'Transfer' || matchedRule.txType === 'Income' ? 'None' : matchedRule.taxFlag,
        isRecurring,
        matchReason: `Matched rule "${matchedRule.normalizedVendor}" (${matchedRule.confidenceHits} prior matches)`,
        matchedRuleId: matchedRule.id,
        isDuplicate,
        suggestedProjectId: matchedRule.projectId ?? matchedProject?.id ?? null,
        matchedTransferId: null,
        matchedTransferSummary: null,
        externalFitId: row.externalFitId ?? null,
      };
    }

    // Step C: Smart CPA & transfer heuristics
    const heuristic = classifyByHeuristics(row.rawDescription, vendorName, row.amountCents, row.bankTransactionType);
    return {
      tempId: `preview_${idx}_${dedupeHash}`,
      txDate: row.txDate,
      rawDescription: row.rawDescription,
      vendorName: heuristic.txType === 'Transfer' && heuristic.category === 'Credit Card Payment' ? 'Credit Card Payment' : vendorName,
      amountCents: row.amountCents,
      txType: heuristic.txType,
      category: heuristic.category,
      isTaxDeductible: heuristic.isTaxDeductible,
      taxFlag: heuristic.taxFlag,
      isRecurring,
      matchReason: heuristic.reason,
      matchedRuleId: null,
      isDuplicate,
      suggestedProjectId: heuristic.txType === 'Transfer' ? null : matchedProject?.id ?? null,
      matchedTransferId: null,
      matchedTransferSummary: null,
      externalFitId: row.externalFitId ?? null,
    };
  });
}

export function previewRuleMatchCount(
  rule: CategorizationRule,
  transactions: Transaction[],
): number {
  let count = 0;
  for (const tx of transactions) {
    if (matchesCategorizationRule(rule, tx.rawDescription, tx.vendorName, tx.amountCents, tx.accountId)) {
      count += 1;
    }
  }
  return count;
}

export function effectiveDeductibleCents(tx: Pick<Transaction, 'amountCents' | 'isTaxDeductible' | 'taxFlag' | 'txType'>): number {
  if (!tx.isTaxDeductible || tx.txType === 'Income' || tx.txType === 'Transfer') return 0;
  return Math.round(Math.abs(tx.amountCents) * getDeductibleRatio(tx.taxFlag));
}
