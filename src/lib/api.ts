import type {
  AuthStatusResponse,
  ParsedBankRow,
  Project,
  ProjectMilestone,
  ReleaseState,
  Transaction,
  User,
  UserRole,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../shared/types.ts';

let sessionTokenInMemory: string | null = null;

export function setSessionToken(token: string | null) {
  sessionTokenInMemory = token;
}

export function getSessionToken(): string | null {
  return sessionTokenInMemory;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (sessionTokenInMemory) {
    headers.set('Authorization', `Bearer ${sessionTokenInMemory}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(path, { ...init, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload as T;
}

export const api = {
  getAuthStatus: () => apiRequest<AuthStatusResponse>('/api/v1/auth/status'),

  bootstrap: (body: {
    fullName: string;
    email: string;
    password: string;
    includeSampleData: boolean;
    companyName?: string;
    companyTagline?: string;
    logoDataUrl?: string | null;
  }) =>
    apiRequest<{ token: string; user: User }>('/api/v1/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    apiRequest<{ token: string; user: User }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  logout: () => apiRequest<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),

  createUser: (body: { fullName: string; email: string; role: UserRole; password: string }) =>
    apiRequest<{ user: User }>('/api/v1/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getWorkspace: () => apiRequest<WorkspaceSnapshot>('/api/v1/workspace'),

  updateWorkspaceSettings: (body: {
    companyName: string;
    companyTagline: string;
    logoDataUrl?: string | null;
    clearLogo?: boolean;
  }) =>
    apiRequest<{ workspaceSettings: WorkspaceSettings }>('/api/v1/workspace/settings', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createCompany: (body: {
    name: string;
    industry: string;
    website: string;
    pipelineStage: string;
    annualValueCents: number;
    billingAddress: string;
    notes: string;
  }) =>
    apiRequest('/api/v1/crm/companies', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createContact: (body: {
    companyId: string;
    fullName: string;
    title: string;
    email: string;
    phone: string;
    isPrimary: boolean;
  }) =>
    apiRequest('/api/v1/crm/contacts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createInteraction: (body: {
    companyId: string;
    contactId?: string | null;
    projectId?: string | null;
    channel: string;
    subject: string;
    body: string;
  }) =>
    apiRequest('/api/v1/crm/interactions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createQuote: (body: {
    companyId: string;
    projectId?: string | null;
    title: string;
    amountCents: number;
    status: string;
    validUntil: string;
    notes: string;
  }) =>
    apiRequest('/api/v1/crm/quotes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createProject: (body: {
    name: string;
    category: Project['category'];
    status: Project['status'];
    companyId: string | null;
    budgetCents: number;
    deadline: string;
    leadEngineer: string;
    summary: string;
    notes: string;
  }) =>
    apiRequest<{ project: Project }>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProjectStatus: (projectId: string, status: Project['status']) =>
    apiRequest<{ project: Project }>(`/api/v1/projects/${projectId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createMilestone: (projectId: string, body: { title: string; dueDate: string; status: ProjectMilestone['status']; owner: string }) =>
    apiRequest(`/api/v1/projects/${projectId}/milestones`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  toggleMilestone: (milestoneId: string, status: ProjectMilestone['status']) =>
    apiRequest(`/api/v1/milestones/${milestoneId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createProjectItem: (
    projectId: string,
    body: { itemType: string; title: string; description: string; status: string; severity?: string; dueDate?: string },
  ) =>
    apiRequest(`/api/v1/projects/${projectId}/items`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createDocument: (body: {
    docNumber?: string;
    title: string;
    docType: string;
    projectId: string | null;
    companyId: string | null;
    tags: string[];
    description: string;
    fileName: string;
    mimeType: string;
    fileBase64?: string;
    changeNote: string;
  }) =>
    apiRequest('/api/v1/documents', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  addDocumentRevision: (
    documentId: string,
    body: { fileName: string; mimeType: string; fileBase64?: string; changeNote: string },
  ) =>
    apiRequest(`/api/v1/documents/${documentId}/revisions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateDocumentReleaseState: (documentId: string, releaseState: ReleaseState) =>
    apiRequest(`/api/v1/documents/${documentId}/release-state`, {
      method: 'PATCH',
      body: JSON.stringify({ releaseState }),
    }),

  createAccount: (body: {
    name: string;
    accountType: 'Checking' | 'Savings' | 'Credit Card' | 'Asset' | 'Liability';
    institution: string;
    last4?: string;
    balanceCents: number;
  }) =>
    apiRequest<{ account: import('../shared/types.ts').FinancialAccount }>('/api/v1/accounts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateAccount: (
    accountId: string,
    body: {
      name: string;
      accountType: 'Checking' | 'Savings' | 'Credit Card' | 'Asset' | 'Liability';
      institution: string;
      last4?: string;
      balanceCents: number;
    },
  ) =>
    apiRequest<{ account: import('../shared/types.ts').FinancialAccount }>(`/api/v1/accounts/${accountId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteAccount: (accountId: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/accounts/${accountId}`, {
      method: 'DELETE',
    }),

  parseBankFile: (body: {
    fileName: string;
    csvText?: string;
    fileBase64?: string;
    accountId?: string | null;
    invertSigns?: boolean;
  }) =>
    apiRequest<{
      rows: ParsedBankRow[];
      accountHintLast4: string | null;
      accountHintType: import('../shared/types.ts').FinancialAccount['accountType'] | null;
      suggestedAccountId: string | null;
      suggestedInvertSigns: boolean;
      appliedInvertSigns: boolean;
    }>('/api/v1/bank-import/parse', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  commitBankImport: (body: {
    fileName: string;
    sourceAccount: string;
    accountId: string | null;
    rows: Array<{
      txDate: string;
      rawDescription: string;
      vendorName: string;
      amountCents: number;
      txType: Transaction['txType'];
      category: string;
      isTaxDeductible: boolean;
      taxFlag: Transaction['taxFlag'];
      isRecurring: boolean;
      matchReason: string;
      matchedRuleId: string | null;
      matchedTransferId?: string | null;
      projectId: string | null;
      dedupeHash: string;
      learnRule: boolean;
      confidenceLevel?: import('../shared/types.ts').ConfidenceLevel;
      reviewStatus?: import('../shared/types.ts').ReviewStatus;
      confidenceReason?: string;
    }>;
  }) =>
    apiRequest<{ importedCount: number; rulesLearnedCount: number; transfersLinkedCount: number }>(
      '/api/v1/bank-import/commit',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  deleteBankImportBatch: (importId: string) =>
    apiRequest<{ deletedCount: number }>(`/api/v1/bank-imports/${importId}`, {
      method: 'DELETE',
    }),

  createRule: (body: {
    vendorPattern: string;
    matchMode: NonNullable<import('../shared/types.ts').CategorizationRule['matchMode']>;
    normalizedVendor: string;
    category: string;
    txType: Transaction['txType'];
    isTaxDeductible: boolean;
    taxFlag: Transaction['taxFlag'];
    accountId?: string | null;
    direction?: NonNullable<import('../shared/types.ts').CategorizationRule['direction']>;
    minAmountCents?: number | null;
    maxAmountCents?: number | null;
    projectId?: string | null;
    priority?: number;
    explanation?: string;
  }) =>
    apiRequest<{ rule: import('../shared/types.ts').CategorizationRule }>('/api/v1/rules', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  toggleRule: (ruleId: string, isActive: boolean) =>
    apiRequest(`/api/v1/rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  updateRule: (
    ruleId: string,
    body: Partial<{
      isActive: boolean;
      vendorPattern: string;
      matchMode: NonNullable<import('../shared/types.ts').CategorizationRule['matchMode']>;
      normalizedVendor: string;
      category: string;
      txType: Transaction['txType'];
      isTaxDeductible: boolean;
      taxFlag: Transaction['taxFlag'];
      accountId: string | null;
      direction: NonNullable<import('../shared/types.ts').CategorizationRule['direction']>;
      minAmountCents: number | null;
      maxAmountCents: number | null;
      projectId: string | null;
      priority: number;
      explanation: string;
    }>,
  ) =>
    apiRequest<{ ok: boolean; rule: import('../shared/types.ts').CategorizationRule }>(`/api/v1/rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteRule: (ruleId: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/rules/${ruleId}`, {
      method: 'DELETE',
    }),

  applyRulesToLedger: () =>
    apiRequest<{ updatedCount: number }>('/api/v1/rules/apply', {
      method: 'POST',
    }),

  updateTransaction: (
    txId: string,
    body: {
      category: string;
      taxFlag: Transaction['taxFlag'];
      isTaxDeductible: boolean;
      txType?: Transaction['txType'];
      accountId?: string | null;
      projectId?: string | null;
      confidenceLevel?: import('../shared/types.ts').ConfidenceLevel;
      reviewStatus?: import('../shared/types.ts').ReviewStatus;
      confidenceReason?: string;
    },
  ) =>
    apiRequest(`/api/v1/transactions/${txId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteTransaction: (txId: string) =>
    apiRequest<{ deletedCount: number }>(`/api/v1/transactions/${txId}`, {
      method: 'DELETE',
    }),

  deleteTransactionsBulk: (ids: string[]) =>
    apiRequest<{ deletedCount: number }>('/api/v1/transactions/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  resetTransactions: (body: { resetAccountBalances: boolean; clearRules: boolean }) =>
    apiRequest<{ deletedCount: number }>('/api/v1/transactions/reset', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
