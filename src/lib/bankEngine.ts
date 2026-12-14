import type {
  CategorizationRule,
  ParsedBankRow,
  Project,
  TaxFlag,
  Transaction,
  TransactionType,
} from '../shared/types.ts';

export interface RawBankRow {
  txDate: string;
  rawDescription: string;
  amountCents: number;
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
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) =>
    ['date', 'post date', 'posting date', 'transaction date', 'tx_date'].includes(h) || h.includes('date'),
  );
  const descIdx = headers.findIndex((h) =>
    ['description', 'memo', 'payee', 'merchant', 'name', 'details'].some((k) => h.includes(k)),
  );
  const amountIdx = headers.findIndex((h) => h === 'amount' || h.includes('amount'));
  const debitIdx = headers.findIndex((h) => h === 'debit' || h.includes('withdrawal') || h.includes('debit'));
  const creditIdx = headers.findIndex((h) => h === 'credit' || h.includes('deposit') || h.includes('credit'));

  if (dateIdx === -1 || descIdx === -1 || (amountIdx === -1 && debitIdx === -1 && creditIdx === -1)) {
    throw new Error('CSV must include Date, Description, and Amount (or Debit/Credit) columns.');
  }

  const rows: RawBankRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;
    const rawDate = cols[dateIdx] ?? '';
    const rawDescription = cols[descIdx] ?? '';
    if (!rawDescription) continue;

    let amountCents = 0;
    if (amountIdx !== -1) {
      amountCents = parseMoneyToCents(cols[amountIdx] ?? '0');
    } else {
      const debit = debitIdx !== -1 ? Math.abs(parseMoneyToCents(cols[debitIdx] ?? '0')) : 0;
      const credit = creditIdx !== -1 ? Math.abs(parseMoneyToCents(cols[creditIdx] ?? '0')) : 0;
      amountCents = credit > 0 ? credit : -debit;
    }

    rows.push({
      txDate: normalizeDateString(rawDate),
      rawDescription,
      amountCents,
    });
  }
  return rows;
}

export function normalizeVendorName(rawDescription: string): string {
  let clean = rawDescription
    .replace(/^(SQ\s*\*|TST\s*\*|PAYPAL\s*\*|ACH\s+DEBIT\s+|ACH\s+CREDIT\s+|POS\s+PURCHASE\s+|CHECKCARD\s+\d+\s+)/i, '')
    .replace(/\b(REF|AUTH|ID|CONF)#?\s*[A-Z0-9-]+/gi, '')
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
    [/aws|amazon web services/i, 'Amazon Web Services'],
    [/hetzner/i, 'Hetzner Cloud'],
    [/delta air|united air|alaska air/i, 'Airline Travel'],
    [/marriott|hilton|hyatt/i, 'Lodging & Travel'],
    [/chevron|shell|exxon/i, 'Fuel / Vehicle'],
    [/comcast|starlink|verizon/i, 'Internet & Telecom'],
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

export function computeTxDedupeHash(txDate: string, amountCents: number, rawDescription: string): string {
  const normalized = `${txDate}|${amountCents}|${rawDescription.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tx_${(hash >>> 0).toString(16)}`;
}

interface HeuristicClassification {
  category: string;
  txType: TransactionType;
  isTaxDeductible: boolean;
  taxFlag: TaxFlag;
  reason: string;
}

function classifyByHeuristics(rawDescription: string, vendorName: string, amountCents: number): HeuristicClassification {
  const text = `${rawDescription} ${vendorName}`.toLowerCase();

  if (amountCents > 0) {
    if (/transfer|xfer|internal/i.test(text)) {
      return {
        category: 'Internal Transfer',
        txType: 'Transfer',
        isTaxDeductible: false,
        taxFlag: 'None',
        reason: 'Positive transfer keyword detected',
      };
    }
    return {
      category: /consulting|engineering|milestone|invoice|ach|wire/i.test(text)
        ? 'Engineering & Product Revenue'
        : 'Client Payment',
      txType: 'Income',
      isTaxDeductible: false,
      taxFlag: 'None',
      reason: 'Incoming credit deposit',
    };
  }

  const absCents = Math.abs(amountCents);

  if (/mcmaster|misumi|grainger|fastenal/i.test(text)) {
    return {
      category: 'Materials & Hardware',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Materials & COGS',
      reason: 'Industrial hardware supplier pattern',
    };
  }
  if (/digikey|mouser|jlcpcb|pcbway|oshpark|bluerobotics|subconn|macartney|sapphire|optics/i.test(text)) {
    return {
      category: 'Subsea & Electronics R&D',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'R&D Activity',
      reason: 'Electronics/subsea prototyping vendor pattern',
    };
  }
  if (/xometry|protolabs|sendcutsend|machine shop|cnc|anodiz/i.test(text)) {
    return {
      category: 'Custom Machining & Fabrication',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'R&D Activity',
      reason: 'Fabrication and prototyping vendor pattern',
    };
  }
  if (/solidworks|altium|onshape|autodesk|ansys|github|hetzner|aws|cloudflare/i.test(text)) {
    return {
      category: 'Engineering Software & Hosting',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Operating Expense',
      reason: 'Engineering CAD/EDA or infrastructure subscription',
    };
  }
  if (/airline|delta|united|alaska|marriott|hilton|hyatt|hotel|uber|lyft|rental car/i.test(text)) {
    return {
      category: 'Travel & Field Trials',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Travel Expense',
      reason: 'Travel/field deployment keyword detected',
    };
  }
  if (/chevron|shell|exxon|fuel|auto|parking|toll/i.test(text)) {
    return {
      category: 'Vehicle & Transport',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Vehicle Expense',
      reason: 'Vehicle/fuel keyword detected',
    };
  }
  if (/starlink|comcast|verizon|electric|utilities|office/i.test(text)) {
    return {
      category: 'Office & Connectivity',
      txType: 'Expense',
      isTaxDeductible: true,
      taxFlag: 'Home Office',
      reason: 'Workshop/home office utility keyword detected',
    };
  }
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
): ParsedBankRow[] {
  const existingHashes = new Set(
    existingTransactions.map((t) => t.dedupeHash || computeTxDedupeHash(t.txDate, t.amountCents, t.rawDescription)),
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

  return rawRows.map((row, idx) => {
    const vendorName = normalizeVendorName(row.rawDescription);
    const dedupeHash = computeTxDedupeHash(row.txDate, row.amountCents, row.rawDescription);
    const isDuplicate = existingHashes.has(dedupeHash);

    const matchedRule = rules.find(
      (rule) =>
        rule.isActive &&
        (row.rawDescription.toLowerCase().includes(rule.vendorPattern.toLowerCase()) ||
          vendorName.toLowerCase().includes(rule.vendorPattern.toLowerCase())),
    );

    const isRecurring = (vendorCounts.get(vendorName.toLowerCase()) ?? 0) >= 2;

    // Try matching a project code or name in the memo (e.g. "SK-101")
    const matchedProject = activeProjects.find(
      (p) =>
        row.rawDescription.toLowerCase().includes(p.code.toLowerCase()) ||
        row.rawDescription.toLowerCase().includes(p.name.toLowerCase().split(' ')[0]),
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
        isTaxDeductible: matchedRule.isTaxDeductible,
        taxFlag: matchedRule.taxFlag,
        isRecurring,
        matchReason: `Matched learned rule "${matchedRule.normalizedVendor}" (${matchedRule.confidenceHits} prior matches)`,
        matchedRuleId: matchedRule.id,
        isDuplicate,
        suggestedProjectId: matchedProject?.id ?? null,
      };
    }

    const heuristic = classifyByHeuristics(row.rawDescription, vendorName, row.amountCents);
    return {
      tempId: `preview_${idx}_${dedupeHash}`,
      txDate: row.txDate,
      rawDescription: row.rawDescription,
      vendorName,
      amountCents: row.amountCents,
      txType: heuristic.txType,
      category: heuristic.category,
      isTaxDeductible: heuristic.isTaxDeductible,
      taxFlag: heuristic.taxFlag,
      isRecurring,
      matchReason: heuristic.reason,
      matchedRuleId: null,
      isDuplicate,
      suggestedProjectId: matchedProject?.id ?? null,
    };
  });
}
