export type UserRole = 'admin' | 'engineer' | 'finance' | 'viewer';

export type ModuleId =
  | 'dashboard'
  | 'crm'
  | 'projects'
  | 'documents'
  | 'bank-import'
  | 'financials'
  | 'future-products'
  | 'future-inventory'
  | 'future-purchasing'
  | 'future-manufacturing'
  | 'settings';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface Company {
  id: string;
  name: string;
  industry: string;
  website: string;
  pipelineStage: 'Lead' | 'Qualified' | 'Proposal' | 'Active Customer' | 'Dormant';
  annualValueCents: number;
  billingAddress: string;
  notes: string;
  createdAt: string;
}

export interface Contact {
  id: string;
  companyId: string;
  fullName: string;
  title: string;
  email: string;
  phone: string;
  isPrimary: boolean;
  createdAt: string;
}

export interface Interaction {
  id: string;
  companyId: string;
  contactId?: string | null;
  projectId?: string | null;
  channel: 'Note' | 'Email' | 'Meeting' | 'Call';
  subject: string;
  body: string;
  occurredAt: string;
  createdBy: string;
}

export type ProjectCategory =
  | 'Subsea Product'
  | 'Engineering Contract'
  | 'Manufacturing Run'
  | 'R&D'
  | 'Product Launch';

export type ProjectStatus =
  | 'Planning'
  | 'Active'
  | 'In Review'
  | 'Blocked'
  | 'Completed'
  | 'On Hold';

export interface ProjectMilestone {
  id: string;
  projectId: string;
  title: string;
  dueDate: string;
  status: 'Pending' | 'In Progress' | 'Completed' | 'At Risk';
  owner: string;
}

export interface ProjectItem {
  id: string;
  projectId: string;
  itemType: 'Design Review' | 'Requirement' | 'Risk' | 'Deliverable';
  title: string;
  description: string;
  status: 'Open' | 'Approved' | 'Mitigated' | 'Delivered' | 'Closed';
  severity?: 'Low' | 'Medium' | 'High';
  dueDate?: string;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  category: ProjectCategory;
  status: ProjectStatus;
  companyId: string | null;
  budgetCents: number;
  spentCents: number;
  deadline: string;
  leadEngineer: string;
  summary: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Quote {
  id: string;
  quoteNumber: string;
  companyId: string;
  projectId: string | null;
  title: string;
  amountCents: number;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Expired';
  validUntil: string;
  notes: string;
  createdAt: string;
}

export type DocumentType = 'CAD' | 'Drawing' | 'PDF' | 'Specification' | 'Test Report' | 'Photo';
export type ReleaseState = 'Draft' | 'In Review' | 'Released' | 'Obsolete';

export interface DocumentRevision {
  id: string;
  documentId: string;
  revisionCode: string;
  releaseState: ReleaseState;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageKey: string;
  previewUrl?: string;
  changeNote: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  uploadedBy: string;
  createdAt: string;
}

export interface EngineeringDocument {
  id: string;
  docNumber: string;
  title: string;
  docType: DocumentType;
  projectId: string | null;
  companyId: string | null;
  currentRevision: string;
  releaseState: ReleaseState;
  tags: string[];
  description: string;
  revisions: DocumentRevision[];
  createdAt: string;
  updatedAt: string;
}

export interface FinancialAccount {
  id: string;
  name: string;
  accountType: 'Checking' | 'Savings' | 'Credit Card' | 'Asset' | 'Liability';
  institution: string;
  last4?: string;
  balanceCents: number;
  updatedAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  companyId: string;
  projectId: string | null;
  amountCents: number;
  status: 'Draft' | 'Sent' | 'Paid' | 'Overdue' | 'Void';
  issuedDate: string;
  dueDate: string;
  paidDate?: string | null;
  notes: string;
}

export interface Bill {
  id: string;
  billNumber: string;
  vendorName: string;
  projectId: string | null;
  category: string;
  amountCents: number;
  status: 'Open' | 'Scheduled' | 'Paid' | 'Overdue';
  dueDate: string;
  paidDate?: string | null;
  isTaxDeductible: boolean;
  taxFlag: string;
}

export type TransactionType =
  | 'Income'
  | 'Expense'
  | 'Asset'
  | 'Transfer'
  | 'Equity'
  | 'Liability'
  | 'Refund';

export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ReviewStatus = 'verified' | 'needs_review' | 'ok';

export type TaxFlag =
  | 'None'
  | 'R&D Activity'
  | 'Equipment / Section 179'
  | 'Materials & COGS'
  | 'Website & Cloud Hosting'
  | 'Software & SaaS'
  | 'Contract Labor / 1099'
  | 'Advertising & Marketing'
  | 'Legal & Professional'
  | 'Business Insurance'
  | 'Bank & Merchant Fees'
  | 'Business Meals (50%)'
  | 'Travel Expense'
  | 'Vehicle Expense'
  | 'Facilities & Rent'
  | 'Home Office'
  | 'Payroll & Benefits'
  | 'Loan Interest'
  | 'Non-Deductible Tax Payment'
  | 'Non-Taxable Inflow'
  | 'Operating Expense';

export type RuleMatchMode = 'contains' | 'startsWith' | 'exact' | 'regex';
export type RuleDirection = 'any' | 'inflow' | 'outflow';

export interface CategorizationRule {
  id: string;
  vendorPattern: string;
  matchMode?: RuleMatchMode;
  normalizedVendor: string;
  category: string;
  txType: TransactionType;
  isTaxDeductible: boolean;
  taxFlag: TaxFlag;
  accountId?: string | null;
  direction?: RuleDirection;
  minAmountCents?: number | null;
  maxAmountCents?: number | null;
  projectId?: string | null;
  priority?: number;
  confidenceHits: number;
  explanation: string;
  isActive: boolean;
  createdAt: string;
}

export interface Transaction {
  id: string;
  importId?: string | null;
  accountId?: string | null;
  projectId?: string | null;
  companyId?: string | null;
  txDate: string;
  rawDescription: string;
  vendorName: string;
  amountCents: number;
  txType: TransactionType;
  category: string;
  isTaxDeductible: boolean;
  taxFlag: TaxFlag;
  isRecurring: boolean;
  matchReason: string;
  ruleId?: string | null;
  transferPairId?: string | null;
  confidenceLevel?: ConfidenceLevel;
  reviewStatus?: ReviewStatus;
  confidenceReason?: string;
  status: 'Suggested' | 'Approved' | 'Reconciled';
  dedupeHash?: string;
  createdAt: string;
}

export interface BankImportBatch {
  id: string;
  fileName: string;
  sourceAccount: string;
  accountId?: string | null;
  rowCount: number;
  autoCategorizedCount: number;
  importedBy: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface ParsedBankRow {
  tempId: string;
  txDate: string;
  rawDescription: string;
  vendorName: string;
  amountCents: number;
  txType: TransactionType;
  category: string;
  isTaxDeductible: boolean;
  taxFlag: TaxFlag;
  isRecurring: boolean;
  matchReason: string;
  matchedRuleId: string | null;
  isDuplicate: boolean;
  suggestedProjectId: string | null;
  matchedTransferId?: string | null;
  matchedTransferSummary?: string | null;
  externalFitId?: string | null;
  confidenceLevel?: ConfidenceLevel;
  reviewStatus?: ReviewStatus;
  confidenceReason?: string;
}

export interface FinancialStatements {
  pnl: {
    revenueCents: number;
    cogsCents: number;
    grossProfitCents: number;
    operatingExpensesCents: number;
    rdExpensesCents: number;
    websiteAndSoftwareCents: number;
    marketingExpensesCents: number;
    payrollAndContractorCents: number;
    facilitiesAndOverheadCents: number;
    loanInterestCents: number;
    refundOffsetsCents: number;
    nonDeductibleTaxesCents: number;
    transfersExcludedCents: number;
    transfersExcludedCount: number;
    nonTaxableInflowsCents: number;
    nonTaxableInflowsCount: number;
    netIncomeCents: number;
    categoryBreakdown: Array<{ category: string; amountCents: number; type: TransactionType }>;
  };
  balanceSheet: {
    cashAndCheckingCents: number;
    accountsReceivableCents: number;
    equipmentAssetsCents: number;
    totalAssetsCents: number;
    creditCardAndPayablesCents: number;
    loansPayableCents: number;
    totalLiabilitiesCents: number;
    ownerContributionsCents: number;
    ownerDrawsCents: number;
    ownerEquityCents: number;
  };
  cashFlow: {
    operatingInflowCents: number;
    operatingOutflowCents: number;
    equipmentPurchasesCents: number;
    financingCashFlowCents: number;
    netCashFlowCents: number;
    monthlyBurnCents: number;
    runwayMonths: number | null;
  };
  taxSummary: {
    totalDeductibleCents: number;
    rdQualifiedCents: number;
    section179EquipmentCents: number;
    websiteAndCloudCents: number;
    contractLabor1099Cents: number;
    mealsDeductibleCents: number;
    professionalAndInsuranceCents: number;
    travelAndVehicleCents: number;
    homeOfficeCents: number;
    nonTaxableEquityCents: number;
    nonTaxableLoansCents: number;
    taxRefundsCents: number;
    nonDeductibleTaxesCents: number;
    ownerDrawsCents: number;
    loanPrincipalCents: number;
    refundOffsetsCents: number;
    needsReviewCount: number;
    verifyCount: number;
    flaggedCount: number;
    byFlag: Array<{ flag: TaxFlag; amountCents: number; deductibleCents: number; count: number }>;
  };
}

export interface WorkspaceSettings {
  companyName: string;
  companyTagline: string;
  logoStorageKey: string | null;
  logoUrl: string | null;
  updatedAt: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
  hasEnvPasscode: boolean;
  userCount: number;
  workspaceSettings: WorkspaceSettings;
}

export interface WorkspaceSnapshot {
  workspaceSettings: WorkspaceSettings;
  companies: Company[];
  contacts: Contact[];
  interactions: Interaction[];
  projects: Project[];
  milestones: ProjectMilestone[];
  projectItems: ProjectItem[];
  quotes: Quote[];
  documents: EngineeringDocument[];
  accounts: FinancialAccount[];
  invoices: Invoice[];
  bills: Bill[];
  transactions: Transaction[];
  rules: CategorizationRule[];
  bankImports: BankImportBatch[];
  auditLogs: AuditLogEntry[];
  users: User[];
  runtimeInfo: {
    storageBackend: 'postgresql' | 'local-embedded';
    documentStoragePath: string;
    version: string;
    apiVersion: string;
    latestMigration?: string | null;
    migrationCount?: number;
  };
}

