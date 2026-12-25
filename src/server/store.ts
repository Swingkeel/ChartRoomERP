import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { buildPgConfig, runPostgresMigrationsWithRetry } from './migrate.ts';
import { createDefaultSeedData } from './seedData.ts';
import { hashPassword, hashSessionToken } from './auth.ts';
import {
  getLogoMimeTypeFromKey,
  normalizeWorkspaceBranding,
  validateLogoDataUrl,
  verifyRasterMagicBytes,
} from '../lib/branding.ts';
import { matchesCategorizationRule } from '../lib/bankEngine.ts';
import { normalizeTaxFlagForType } from '../lib/taxCategories.ts';
import type {
  AuditLogEntry,
  AuthStatusResponse,
  BankImportBatch,
  Bill,
  CategorizationRule,
  Company,
  Contact,
  DocumentRevision,
  EngineeringDocument,
  FinancialAccount,
  Interaction,
  Invoice,
  Project,
  ProjectItem,
  ProjectMilestone,
  Quote,
  ReleaseState,
  Transaction,
  User,
  UserRole,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../shared/types.ts';

interface StoredUser extends User {
  passwordHash: string;
}

interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
}

interface LocalStoreFile {
  workspaceSettings: WorkspaceSettings;
  users: StoredUser[];
  sessions: StoredSession[];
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
  rules: CategorizationRule[];
  transactions: Transaction[];
  bankImports: BankImportBatch[];
  auditLogs: AuditLogEntry[];
}

export interface CreateDocumentInput {
  docNumber: string;
  title: string;
  docType: EngineeringDocument['docType'];
  projectId: string | null;
  companyId: string | null;
  tags: string[];
  description: string;
  fileName: string;
  mimeType: string;
  fileBase64?: string;
  changeNote: string;
  uploadedBy: string;
}

export interface AddRevisionInput {
  documentId: string;
  fileName: string;
  mimeType: string;
  fileBase64?: string;
  changeNote: string;
  uploadedBy: string;
}

function nextRevisionLetter(current: string): string {
  const code = current.trim().toUpperCase();
  if (!code) return 'A';
  const lastChar = code.charCodeAt(code.length - 1);
  if (lastChar >= 65 && lastChar < 90) {
    return code.slice(0, -1) + String.fromCharCode(lastChar + 1);
  }
  return `${code}1`;
}

function mapAccountRow(a: Record<string, any>): FinancialAccount {
  return {
    id: a.id,
    name: a.name,
    accountType: a.account_type,
    institution: a.institution,
    last4: a.last4 ?? '',
    balanceCents: Number(a.balance_cents),
    updatedAt: new Date(a.updated_at).toISOString(),
  };
}

function mapProjectRow(p: Record<string, any>): Project {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    category: p.category,
    status: p.status,
    companyId: p.company_id,
    budgetCents: Number(p.budget_cents),
    spentCents: Number(p.spent_cents),
    deadline: p.deadline ? new Date(p.deadline).toISOString().slice(0, 10) : '',
    leadEngineer: p.lead_engineer,
    summary: p.summary,
    notes: p.notes,
    createdAt: new Date(p.created_at).toISOString(),
    updatedAt: new Date(p.updated_at).toISOString(),
  };
}

function mapInvoiceRow(inv: Record<string, any>): Invoice {
  return {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    companyId: inv.company_id,
    projectId: inv.project_id,
    amountCents: Number(inv.amount_cents),
    status: inv.status,
    issuedDate: new Date(inv.issued_date).toISOString().slice(0, 10),
    dueDate: new Date(inv.due_date).toISOString().slice(0, 10),
    paidDate: inv.paid_date ? new Date(inv.paid_date).toISOString().slice(0, 10) : null,
    notes: inv.notes,
  };
}

function mapBillRow(b: Record<string, any>): Bill {
  return {
    id: b.id,
    billNumber: b.bill_number,
    vendorName: b.vendor_name,
    projectId: b.project_id,
    category: b.category,
    amountCents: Number(b.amount_cents),
    status: b.status,
    dueDate: new Date(b.due_date).toISOString().slice(0, 10),
    paidDate: b.paid_date ? new Date(b.paid_date).toISOString().slice(0, 10) : null,
    isTaxDeductible: b.is_tax_deductible,
    taxFlag: b.tax_flag,
  };
}

function mapTransactionRow(tx: Record<string, any>): Transaction {
  return {
    id: tx.id,
    importId: tx.import_id,
    accountId: tx.account_id,
    projectId: tx.project_id,
    companyId: tx.company_id,
    txDate: new Date(tx.tx_date).toISOString().slice(0, 10),
    rawDescription: tx.raw_description,
    vendorName: tx.vendor_name,
    amountCents: Number(tx.amount_cents),
    txType: tx.tx_type,
    category: tx.category,
    isTaxDeductible: tx.is_tax_deductible,
    taxFlag: tx.tax_flag,
    isRecurring: tx.is_recurring,
    matchReason: tx.match_reason,
    ruleId: tx.rule_id,
    transferPairId: tx.transfer_pair_id ?? null,
    confidenceLevel: tx.confidence_level ?? 'high',
    reviewStatus: tx.review_status ?? 'ok',
    confidenceReason: tx.confidence_reason ?? '',
    status: tx.status,
    dedupeHash: tx.dedupe_hash,
    createdAt: new Date(tx.created_at).toISOString(),
  };
}

function mapRuleRow(r: Record<string, any>): CategorizationRule {
  return {
    id: r.id,
    vendorPattern: r.vendor_pattern,
    matchMode: r.match_mode ?? 'contains',
    normalizedVendor: r.normalized_vendor,
    category: r.category,
    txType: r.tx_type,
    isTaxDeductible: r.is_tax_deductible,
    taxFlag: r.tax_flag,
    accountId: r.account_id ?? null,
    direction: r.direction ?? 'any',
    minAmountCents: r.min_amount_cents != null ? Number(r.min_amount_cents) : null,
    maxAmountCents: r.max_amount_cents != null ? Number(r.max_amount_cents) : null,
    projectId: r.project_id ?? null,
    priority: r.priority ?? 100,
    confidenceHits: r.confidence_hits,
    explanation: r.explanation,
    isActive: r.is_active,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function mapDocumentRevisionRow(r: Record<string, any>): DocumentRevision {
  return {
    id: r.id,
    documentId: r.document_id,
    revisionCode: r.revision_code,
    releaseState: r.release_state,
    fileName: r.file_name,
    mimeType: r.mime_type,
    fileSizeBytes: Number(r.file_size_bytes),
    sha256Checksum: r.sha256_checksum,
    storageKey: r.storage_key,
    previewUrl: r.storage_key.startsWith('/src/')
      ? r.storage_key
      : `/api/v1/documents/files/${encodeURIComponent(r.storage_key)}`,
    changeNote: r.change_note,
    approvedBy: r.approved_by,
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
    uploadedBy: r.uploaded_by,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

function mapDocumentRow(d: Record<string, any>, revisions: DocumentRevision[]): EngineeringDocument {
  return {
    id: d.id,
    docNumber: d.doc_number,
    title: d.title,
    docType: d.doc_type,
    projectId: d.project_id,
    companyId: d.company_id,
    currentRevision: d.current_revision,
    releaseState: d.release_state,
    tags: d.tags ?? [],
    description: d.description,
    revisions,
    createdAt: new Date(d.created_at).toISOString(),
    updatedAt: new Date(d.updated_at).toISOString(),
  };
}

export class ChartroomStore {
  private pgPool: Pool | null = null;
  private backend: 'postgresql' | 'local-embedded' = 'local-embedded';
  private dataDir: string;
  private documentDir: string;
  private storeFilePath: string;
  private writeQueue: Promise<void> = Promise.resolve();
  private latestMigration: string | null = null;
  private migrationCount = 0;

  constructor() {
    this.dataDir = path.resolve(process.env.LOCAL_DATA_DIR || './data');
    this.documentDir = path.resolve(process.env.DOCUMENT_STORAGE_PATH || path.join(this.dataDir, 'documents'));
    this.storeFilePath = path.join(this.dataDir, 'store.json');
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(this.documentDir, { recursive: true });

    const usePostgres = Boolean(process.env.POSTGRES_HOST || process.env.DATABASE_URL);
    if (usePostgres) {
      this.pgPool = new Pool(buildPgConfig());
      const migrationResult = await runPostgresMigrationsWithRetry(this.pgPool);
      this.latestMigration = migrationResult.latestMigration;
      this.migrationCount = migrationResult.totalMigrations;
      this.backend = 'postgresql';
    } else {
      this.backend = 'local-embedded';
      await this.ensureLocalStoreInitialized();
    }
  }

  getRuntimeInfo() {
    return {
      storageBackend: this.backend,
      documentStoragePath: this.documentDir,
      version: '1.2.0',
      apiVersion: 'v1',
      latestMigration: this.latestMigration,
      migrationCount: this.migrationCount,
    };
  }

  private async ensureLocalStoreInitialized(): Promise<void> {
    try {
      await fs.access(this.storeFilePath);
    } catch {
      const empty: LocalStoreFile = {
        workspaceSettings: normalizeWorkspaceBranding({ updatedAt: new Date().toISOString() }),
        users: [],
        sessions: [],
        companies: [],
        contacts: [],
        interactions: [],
        projects: [],
        milestones: [],
        projectItems: [],
        quotes: [],
        documents: [],
        accounts: [],
        invoices: [],
        bills: [],
        rules: [],
        transactions: [],
        bankImports: [],
        auditLogs: [],
      };
      await this.writeLocalStore(empty);
    }
  }

  private async readLocalStore(): Promise<LocalStoreFile> {
    await this.ensureLocalStoreInitialized();
    const raw = await fs.readFile(this.storeFilePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalStoreFile>;
    return {
      workspaceSettings: normalizeWorkspaceBranding(parsed.workspaceSettings),
      users: parsed.users ?? [],
      sessions: parsed.sessions ?? [],
      companies: parsed.companies ?? [],
      contacts: parsed.contacts ?? [],
      interactions: parsed.interactions ?? [],
      projects: parsed.projects ?? [],
      milestones: parsed.milestones ?? [],
      projectItems: parsed.projectItems ?? [],
      quotes: parsed.quotes ?? [],
      documents: parsed.documents ?? [],
      accounts: parsed.accounts ?? [],
      invoices: parsed.invoices ?? [],
      bills: parsed.bills ?? [],
      rules: parsed.rules ?? [],
      transactions: (parsed.transactions ?? []).map((tx) => ({
        ...tx,
        confidenceLevel: tx.confidenceLevel ?? 'high',
        reviewStatus: tx.reviewStatus ?? 'ok',
        confidenceReason: tx.confidenceReason ?? '',
      })),
      bankImports: parsed.bankImports ?? [],
      auditLogs: parsed.auditLogs ?? [],
    };
  }

  private async writeLocalStore(data: LocalStoreFile): Promise<void> {
    const tmpPath = `${this.storeFilePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmpPath, this.storeFilePath);
  }

  private withLocalMutation<T>(mutator: (data: LocalStoreFile) => Promise<T> | T): Promise<T> {
    const task = this.writeQueue.then(async () => {
      const data = await this.readLocalStore();
      const result = await mutator(data);
      await this.writeLocalStore(data);
      return result;
    });
    this.writeQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async saveDocumentBlob(fileName: string, fileBase64?: string): Promise<{ sha256: string; storageKey: string; sizeBytes: number }> {
    const buffer = fileBase64
      ? Buffer.from(fileBase64.replace(/^data:[^;]+;base64,/, ''), 'base64')
      : Buffer.from(`ChartroomERP Document Placeholder: ${fileName}\nGenerated ${new Date().toISOString()}\n`, 'utf8');

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const safeExt = path.extname(fileName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    const storageKey = `${sha256}${safeExt}`;
    const resolvedPath = path.resolve(this.documentDir, storageKey);
    const baseDir = path.resolve(this.documentDir);
    if (!resolvedPath.startsWith(baseDir + path.sep)) {
      throw new Error('Invalid document storage path.');
    }

    // Content-addressed deduplication: only write if checksum doesn't already exist on disk
    try {
      await fs.access(resolvedPath);
    } catch {
      await fs.writeFile(resolvedPath, buffer);
    }

    return { sha256, storageKey, sizeBytes: buffer.byteLength };
  }

  async readDocumentBlob(storageKey: string): Promise<Buffer | null> {
    if (storageKey.startsWith('bundled:')) {
      return null;
    }
    const resolvedPath = path.resolve(this.documentDir, path.basename(storageKey));
    const baseDir = path.resolve(this.documentDir);
    if (!resolvedPath.startsWith(baseDir + path.sep)) {
      throw new Error('Invalid storage key.');
    }
    try {
      return await fs.readFile(resolvedPath);
    } catch {
      return null;
    }
  }

  async saveWorkspaceLogo(logoDataUrl: string): Promise<{ storageKey: string; mimeType: string; sizeBytes: number }> {
    const parsed = validateLogoDataUrl(logoDataUrl);
    const buffer = Buffer.from(parsed.base64Body, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 2 * 1024 * 1024) {
      throw new Error('Logo image exceeds the 2 MB limit.');
    }
    if (!verifyRasterMagicBytes(buffer, parsed.mimeType)) {
      throw new Error('Logo file contents do not match the declared PNG, JPEG, or WebP format.');
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const storageKey = `logo_${sha256.slice(0, 24)}${parsed.ext}`;
    const resolvedPath = path.resolve(this.documentDir, storageKey);
    const baseDir = path.resolve(this.documentDir);
    if (!resolvedPath.startsWith(baseDir + path.sep)) {
      throw new Error('Invalid logo storage path.');
    }

    try {
      await fs.access(resolvedPath);
    } catch {
      await fs.writeFile(resolvedPath, buffer);
    }

    return { storageKey, mimeType: parsed.mimeType, sizeBytes: buffer.byteLength };
  }

  async readWorkspaceLogo(storageKey: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const cleanKey = path.basename(storageKey);
    if (!cleanKey.startsWith('logo_')) {
      return null;
    }
    const mimeType = getLogoMimeTypeFromKey(cleanKey);
    if (!mimeType) {
      return null;
    }
    const currentSettings = await this.getWorkspaceSettings();
    if (currentSettings.logoStorageKey !== cleanKey) {
      return null;
    }

    const resolvedPath = path.resolve(this.documentDir, cleanKey);
    const baseDir = path.resolve(this.documentDir);
    if (!resolvedPath.startsWith(baseDir + path.sep)) {
      throw new Error('Invalid logo storage key.');
    }
    try {
      const buffer = await fs.readFile(resolvedPath);
      return { buffer, mimeType };
    } catch {
      return null;
    }
  }

  async getWorkspaceSettings(): Promise<WorkspaceSettings> {
    if (this.pgPool) {
      const res = await this.pgPool.query<{
        company_name: string;
        company_tagline: string;
        logo_storage_key: string | null;
        updated_at: Date;
      }>('SELECT company_name, company_tagline, logo_storage_key, updated_at FROM workspace_settings WHERE id = TRUE LIMIT 1');
      const row = res.rows[0];
      if (!row) {
        return normalizeWorkspaceBranding({ updatedAt: new Date().toISOString() });
      }
      return normalizeWorkspaceBranding({
        companyName: row.company_name,
        companyTagline: row.company_tagline,
        logoStorageKey: row.logo_storage_key,
        updatedAt: new Date(row.updated_at).toISOString(),
      });
    }

    const data = await this.readLocalStore();
    return normalizeWorkspaceBranding(data.workspaceSettings);
  }

  async updateWorkspaceSettings(
    input: {
      companyName: string;
      companyTagline: string;
      logoDataUrl?: string | null;
      clearLogo?: boolean;
    },
    actorLabel: string,
  ): Promise<WorkspaceSettings> {
    let nextLogoKey: string | null | undefined;
    if (input.clearLogo) {
      nextLogoKey = null;
    } else if (typeof input.logoDataUrl === 'string' && input.logoDataUrl.trim().length > 0) {
      const saved = await this.saveWorkspaceLogo(input.logoDataUrl);
      nextLogoKey = saved.storageKey;
    }

    const now = new Date().toISOString();
    const current = await this.getWorkspaceSettings();
    const normalized = normalizeWorkspaceBranding({
      companyName: input.companyName,
      companyTagline: input.companyTagline,
      logoStorageKey: nextLogoKey !== undefined ? nextLogoKey : current.logoStorageKey,
      updatedAt: now,
    });

    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO workspace_settings (id, company_name, company_tagline, logo_storage_key, updated_at)
         VALUES (TRUE, $1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET
           company_name = EXCLUDED.company_name,
           company_tagline = EXCLUDED.company_tagline,
           logo_storage_key = EXCLUDED.logo_storage_key,
           updated_at = EXCLUDED.updated_at`,
        [normalized.companyName, normalized.companyTagline, normalized.logoStorageKey, now],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'workspace.branding_updated', 'workspace', 'settings', `Updated workspace branding to ${normalized.companyName}`],
      );
      return normalized;
    }

    return this.withLocalMutation((data) => {
      data.workspaceSettings = normalized;
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'workspace.branding_updated',
        entityType: 'workspace',
        entityId: 'settings',
        summary: `Updated workspace branding to ${normalized.companyName}`,
        createdAt: now,
      });
      return normalized;
    });
  }

  // ---------------------------------------------------------------------------
  // Identity & RBAC
  // ---------------------------------------------------------------------------
  async getAuthStatus(): Promise<AuthStatusResponse> {
    const envPass = process.env.CHARTROOM_ADMIN_PASSCODE || process.env.SWINGKEEL_ADMIN_PASSCODE;
    const hasEnvPasscode = Boolean(envPass && envPass.trim().length > 0);
    const workspaceSettings = await this.getWorkspaceSettings();
    if (this.pgPool) {
      const res = await this.pgPool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
      const count = Number(res.rows[0]?.count ?? '0');
      return { initialized: count > 0, hasEnvPasscode, userCount: count, workspaceSettings };
    }
    const store = await this.readLocalStore();
    return { initialized: store.users.length > 0, hasEnvPasscode, userCount: store.users.length, workspaceSettings };
  }

  async bootstrapFounder(input: {
    fullName: string;
    email: string;
    password: string;
    includeSampleData: boolean;
    companyName?: string;
    companyTagline?: string;
    logoDataUrl?: string | null;
  }): Promise<User> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = hashPassword(input.password);
    let logoStorageKey: string | null = null;
    if (typeof input.logoDataUrl === 'string' && input.logoDataUrl.trim().length > 0) {
      const savedLogo = await this.saveWorkspaceLogo(input.logoDataUrl);
      logoStorageKey = savedLogo.storageKey;
    }
    const now = new Date().toISOString();
    const workspaceSettings = normalizeWorkspaceBranding({
      companyName: input.companyName,
      companyTagline: input.companyTagline,
      logoStorageKey,
      updatedAt: now,
    });

    if (this.pgPool) {
      const existing = await this.pgPool.query('SELECT id FROM users LIMIT 1');
      if (existing.rows.length > 0) {
        throw new Error('Workspace is already initialized.');
      }
      const res = await this.pgPool.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        created_at: Date;
      }>(
        `INSERT INTO users (email, full_name, role, password_hash)
         VALUES ($1, $2, 'admin', $3)
         RETURNING id, email, full_name, role, is_active, created_at`,
        [email, input.fullName.trim(), passwordHash],
      );
      await this.pgPool.query(
        `INSERT INTO workspace_settings (id, company_name, company_tagline, logo_storage_key, updated_at)
         VALUES (TRUE, $1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET
           company_name = EXCLUDED.company_name,
           company_tagline = EXCLUDED.company_tagline,
           logo_storage_key = EXCLUDED.logo_storage_key,
           updated_at = EXCLUDED.updated_at`,
        [workspaceSettings.companyName, workspaceSettings.companyTagline, workspaceSettings.logoStorageKey, now],
      );
      const row = res.rows[0];
      if (input.includeSampleData) {
        await this.seedPostgresIfEmpty();
      }
      return {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        isActive: row.is_active,
        createdAt: row.created_at.toISOString(),
      };
    }

    return this.withLocalMutation((data) => {
      if (data.users.length > 0) {
        throw new Error('Workspace is already initialized.');
      }
      data.workspaceSettings = workspaceSettings;
      const user: StoredUser = {
        id: crypto.randomUUID(),
        email,
        fullName: input.fullName.trim(),
        role: 'admin',
        isActive: true,
        passwordHash,
        createdAt: now,
      };
      data.users.push(user);

      if (input.includeSampleData && data.projects.length === 0) {
        const seed = createDefaultSeedData();
        data.companies = seed.companies;
        data.contacts = seed.contacts;
        data.interactions = seed.interactions;
        data.projects = seed.projects;
        data.milestones = seed.milestones;
        data.projectItems = seed.projectItems;
        data.quotes = seed.quotes;
        data.documents = seed.documents;
        data.accounts = seed.accounts;
        data.invoices = seed.invoices;
        data.bills = seed.bills;
        data.rules = seed.rules;
        data.transactions = seed.transactions;
        data.bankImports = seed.bankImports;
        data.auditLogs = seed.auditLogs;
      }

      const { passwordHash: _ph, ...safeUser } = user;
      return safeUser;
    });
  }

  private async seedPostgresIfEmpty(): Promise<void> {
    if (!this.pgPool) return;
    const countRes = await this.pgPool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM projects');
    if (Number(countRes.rows[0]?.count ?? '0') > 0) return;

    const seed = createDefaultSeedData();
    const client = await this.pgPool.connect();
    try {
      await client.query('BEGIN');
      const idMap = new Map<string, string>();
      const mapUuid = (oldId: string | null | undefined): string | null => {
        if (!oldId) return null;
        if (!idMap.has(oldId)) idMap.set(oldId, crypto.randomUUID());
        return idMap.get(oldId)!;
      };

      for (const c of seed.companies) {
        await client.query(
          `INSERT INTO companies (id, name, industry, website, pipeline_stage, annual_value_cents, billing_address, notes, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [mapUuid(c.id), c.name, c.industry, c.website, c.pipelineStage, c.annualValueCents, c.billingAddress, c.notes, c.createdAt],
        );
      }
      for (const ct of seed.contacts) {
        await client.query(
          `INSERT INTO contacts (id, company_id, full_name, title, email, phone, is_primary, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [mapUuid(ct.id), mapUuid(ct.companyId), ct.fullName, ct.title, ct.email, ct.phone, ct.isPrimary, ct.createdAt],
        );
      }
      for (const p of seed.projects) {
        await client.query(
          `INSERT INTO projects (id, code, name, category, status, company_id, budget_cents, spent_cents, deadline, lead_engineer, summary, notes, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [mapUuid(p.id), p.code, p.name, p.category, p.status, mapUuid(p.companyId), p.budgetCents, p.spentCents, p.deadline || null, p.leadEngineer, p.summary, p.notes, p.createdAt, p.updatedAt],
        );
      }
      for (const m of seed.milestones) {
        await client.query(
          `INSERT INTO project_milestones (id, project_id, title, due_date, status, owner) VALUES ($1, $2, $3, $4, $5, $6)`,
          [mapUuid(m.id), mapUuid(m.projectId), m.title, m.dueDate || null, m.status, m.owner],
        );
      }
      for (const pi of seed.projectItems) {
        await client.query(
          `INSERT INTO project_items (id, project_id, item_type, title, description, status, severity, due_date) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [mapUuid(pi.id), mapUuid(pi.projectId), pi.itemType, pi.title, pi.description, pi.status, pi.severity ?? null, pi.dueDate || null],
        );
      }
      for (const q of seed.quotes) {
        await client.query(
          `INSERT INTO quotes (id, quote_number, company_id, project_id, title, amount_cents, status, valid_until, notes, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [mapUuid(q.id), q.quoteNumber, mapUuid(q.companyId), mapUuid(q.projectId), q.title, q.amountCents, q.status, q.validUntil || null, q.notes, q.createdAt],
        );
      }
      for (const i of seed.interactions) {
        await client.query(
          `INSERT INTO interactions (id, company_id, contact_id, project_id, channel, subject, body, occurred_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [mapUuid(i.id), mapUuid(i.companyId), mapUuid(i.contactId), mapUuid(i.projectId), i.channel, i.subject, i.body, i.occurredAt, i.createdBy],
        );
      }
      for (const d of seed.documents) {
        const docId = mapUuid(d.id)!;
        await client.query(
          `INSERT INTO documents (id, doc_number, title, doc_type, project_id, company_id, current_revision, release_state, tags, description, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [docId, d.docNumber, d.title, d.docType, mapUuid(d.projectId), mapUuid(d.companyId), d.currentRevision, d.releaseState, d.tags, d.description, d.createdAt, d.updatedAt],
        );
        for (const rev of d.revisions) {
          await client.query(
            `INSERT INTO document_revisions (id, document_id, revision_code, release_state, file_name, mime_type, file_size_bytes, sha256_checksum, storage_key, change_note, approved_by, approved_at, uploaded_by, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            [mapUuid(rev.id), docId, rev.revisionCode, rev.releaseState, rev.fileName, rev.mimeType, rev.fileSizeBytes, rev.sha256Checksum, rev.previewUrl || rev.storageKey, rev.changeNote, rev.approvedBy ?? null, rev.approvedAt ?? null, rev.uploadedBy, rev.createdAt],
          );
        }
      }
      for (const a of seed.accounts) {
        await client.query(
          `INSERT INTO financial_accounts (id, name, account_type, institution, last4, balance_cents, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [mapUuid(a.id), a.name, a.accountType, a.institution, a.last4 ?? '', a.balanceCents, a.updatedAt],
        );
      }
      for (const inv of seed.invoices) {
        await client.query(
          `INSERT INTO invoices (id, invoice_number, company_id, project_id, amount_cents, status, issued_date, due_date, paid_date, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [mapUuid(inv.id), inv.invoiceNumber, mapUuid(inv.companyId), mapUuid(inv.projectId), inv.amountCents, inv.status, inv.issuedDate, inv.dueDate, inv.paidDate ?? null, inv.notes],
        );
      }
      for (const b of seed.bills) {
        await client.query(
          `INSERT INTO bills (id, bill_number, vendor_name, project_id, category, amount_cents, status, due_date, paid_date, is_tax_deductible, tax_flag)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [mapUuid(b.id), b.billNumber, b.vendorName, mapUuid(b.projectId), b.category, b.amountCents, b.status, b.dueDate, b.paidDate ?? null, b.isTaxDeductible, b.taxFlag],
        );
      }
      for (const r of seed.rules) {
        await client.query(
          `INSERT INTO categorization_rules (id, vendor_pattern, match_mode, normalized_vendor, category, tx_type, is_tax_deductible, tax_flag, direction, priority, confidence_hits, explanation, is_active, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [mapUuid(r.id), r.vendorPattern, r.matchMode ?? 'contains', r.normalizedVendor, r.category, r.txType, r.isTaxDeductible, r.taxFlag, r.direction ?? 'any', r.priority ?? 100, r.confidenceHits, r.explanation, r.isActive, r.createdAt],
        );
      }
      for (const tx of seed.transactions) {
        await client.query(
          `INSERT INTO transactions (id, account_id, project_id, company_id, tx_date, raw_description, vendor_name, amount_cents, tx_type, category, is_tax_deductible, tax_flag, is_recurring, match_reason, rule_id, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [mapUuid(tx.id), mapUuid(tx.accountId), mapUuid(tx.projectId), mapUuid(tx.companyId), tx.txDate, tx.rawDescription, tx.vendorName, tx.amountCents, tx.txType, tx.category, tx.isTaxDeductible, tx.taxFlag, tx.isRecurring, tx.matchReason, mapUuid(tx.ruleId), tx.status, tx.createdAt],
        );
      }
      for (const bi of seed.bankImports) {
        await client.query(
          `INSERT INTO bank_imports (id, file_name, source_account, account_id, row_count, auto_categorized_count, imported_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [mapUuid(bi.id), bi.fileName, bi.sourceAccount, mapUuid(bi.accountId), bi.rowCount, bi.autoCategorizedCount, bi.importedBy, bi.createdAt],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async authenticateUser(email: string, password: string): Promise<User | null> {
    const cleanEmail = email.trim().toLowerCase();
    const envPasscode = (process.env.CHARTROOM_ADMIN_PASSCODE || process.env.SWINGKEEL_ADMIN_PASSCODE)?.trim();

    if (this.pgPool) {
      const res = await this.pgPool.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        password_hash: string;
        is_active: boolean;
        created_at: Date;
      }>('SELECT * FROM users WHERE email = $1 AND is_active = TRUE LIMIT 1', [cleanEmail]);
      const row = res.rows[0];
      if (!row) return null;
      const validEnvOverride = Boolean(envPasscode && row.role === 'admin' && password === envPasscode);
      const { verifyPassword } = await import('./auth.ts');
      if (!validEnvOverride && !verifyPassword(password, row.password_hash)) {
        return null;
      }
      return {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        isActive: row.is_active,
        createdAt: row.created_at.toISOString(),
      };
    }

    const data = await this.readLocalStore();
    const user = data.users.find((u) => u.email.toLowerCase() === cleanEmail && u.isActive);
    if (!user) return null;
    const validEnvOverride = Boolean(envPasscode && user.role === 'admin' && password === envPasscode);
    const { verifyPassword } = await import('./auth.ts');
    if (!validEnvOverride && !verifyPassword(password, user.passwordHash)) {
      return null;
    }
    const { passwordHash: _ph, ...safe } = user;
    return safe;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.query(
        'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
        [userId, tokenHash, expiresAt.toISOString()],
      );
      return;
    }
    await this.withLocalMutation((data) => {
      data.sessions.push({
        id: crypto.randomUUID(),
        userId,
        tokenHash,
        expiresAt: expiresAt.toISOString(),
      });
    });
  }

  async getUserBySessionToken(rawToken: string): Promise<User | null> {
    const tokenHash = hashSessionToken(rawToken);
    if (this.pgPool) {
      const res = await this.pgPool.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        created_at: Date;
      }>(
        `SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.is_active = TRUE
         LIMIT 1`,
        [tokenHash],
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        isActive: row.is_active,
        createdAt: row.created_at.toISOString(),
      };
    }

    const data = await this.readLocalStore();
    const now = Date.now();
    const sess = data.sessions.find((s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now);
    if (!sess) return null;
    const user = data.users.find((u) => u.id === sess.userId && u.isActive);
    if (!user) return null;
    const { passwordHash: _ph, ...safe } = user;
    return safe;
  }

  async revokeSession(rawToken: string): Promise<void> {
    const tokenHash = hashSessionToken(rawToken);
    if (this.pgPool) {
      await this.pgPool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
      return;
    }
    await this.withLocalMutation((data) => {
      data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash);
    });
  }

  async createUser(input: { email: string; fullName: string; role: UserRole; password: string }): Promise<User> {
    const cleanEmail = input.email.trim().toLowerCase();
    const passwordHash = hashPassword(input.password);

    if (this.pgPool) {
      const res = await this.pgPool.query<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        created_at: Date;
      }>(
        `INSERT INTO users (email, full_name, role, password_hash)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, full_name, role, is_active, created_at`,
        [cleanEmail, input.fullName.trim(), input.role, passwordHash],
      );
      const row = res.rows[0];
      return {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        isActive: row.is_active,
        createdAt: row.created_at.toISOString(),
      };
    }

    return this.withLocalMutation((data) => {
      if (data.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        throw new Error('A user with this email already exists.');
      }
      const user: StoredUser = {
        id: crypto.randomUUID(),
        email: cleanEmail,
        fullName: input.fullName.trim(),
        role: input.role,
        isActive: true,
        passwordHash,
        createdAt: new Date().toISOString(),
      };
      data.users.push(user);
      const { passwordHash: _ph, ...safe } = user;
      return safe;
    });
  }

  // ---------------------------------------------------------------------------
  // Workspace Snapshot
  // ---------------------------------------------------------------------------
  async getWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
    const workspaceSettings = await this.getWorkspaceSettings();
    if (this.pgPool) {
      const [
        companiesRes,
        contactsRes,
        interactionsRes,
        projectsRes,
        milestonesRes,
        itemsRes,
        quotesRes,
        docsRes,
        revsRes,
        accountsRes,
        invoicesRes,
        billsRes,
        txRes,
        rulesRes,
        importsRes,
        auditRes,
        usersRes,
      ] = await Promise.all([
        this.pgPool.query('SELECT * FROM companies ORDER BY name ASC'),
        this.pgPool.query('SELECT * FROM contacts ORDER BY is_primary DESC, full_name ASC'),
        this.pgPool.query('SELECT * FROM interactions ORDER BY occurred_at DESC'),
        this.pgPool.query('SELECT * FROM projects ORDER BY updated_at DESC'),
        this.pgPool.query('SELECT * FROM project_milestones ORDER BY due_date ASC NULLS LAST'),
        this.pgPool.query('SELECT * FROM project_items ORDER BY created_at DESC'),
        this.pgPool.query('SELECT * FROM quotes ORDER BY created_at DESC'),
        this.pgPool.query('SELECT * FROM documents ORDER BY updated_at DESC'),
        this.pgPool.query('SELECT * FROM document_revisions ORDER BY created_at DESC'),
        this.pgPool.query('SELECT * FROM financial_accounts ORDER BY account_type, name'),
        this.pgPool.query('SELECT * FROM invoices ORDER BY issued_date DESC'),
        this.pgPool.query('SELECT * FROM bills ORDER BY due_date ASC'),
        this.pgPool.query('SELECT * FROM transactions ORDER BY tx_date DESC, created_at DESC'),
        this.pgPool.query('SELECT * FROM categorization_rules ORDER BY priority DESC, confidence_hits DESC'),
        this.pgPool.query('SELECT * FROM bank_imports ORDER BY created_at DESC'),
        this.pgPool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40'),
        this.pgPool.query('SELECT id, email, full_name, role, is_active, created_at FROM users ORDER BY created_at ASC'),
      ]);

      const revsByDoc = new Map<string, DocumentRevision[]>();
      for (const r of revsRes.rows) {
        const rev = mapDocumentRevisionRow(r);
        const arr = revsByDoc.get(r.document_id) ?? [];
        arr.push(rev);
        revsByDoc.set(r.document_id, arr);
      }

      return {
        workspaceSettings,
        companies: companiesRes.rows.map((c) => ({
          id: c.id,
          name: c.name,
          industry: c.industry,
          website: c.website,
          pipelineStage: c.pipeline_stage,
          annualValueCents: Number(c.annual_value_cents),
          billingAddress: c.billing_address,
          notes: c.notes,
          createdAt: new Date(c.created_at).toISOString(),
        })),
        contacts: contactsRes.rows.map((ct) => ({
          id: ct.id,
          companyId: ct.company_id,
          fullName: ct.full_name,
          title: ct.title,
          email: ct.email,
          phone: ct.phone,
          isPrimary: ct.is_primary,
          createdAt: new Date(ct.created_at).toISOString(),
        })),
        interactions: interactionsRes.rows.map((i) => ({
          id: i.id,
          companyId: i.company_id,
          contactId: i.contact_id,
          projectId: i.project_id,
          channel: i.channel,
          subject: i.subject,
          body: i.body,
          occurredAt: new Date(i.occurred_at).toISOString(),
          createdBy: i.created_by,
        })),
        projects: projectsRes.rows.map(mapProjectRow),
        milestones: milestonesRes.rows.map((m) => ({
          id: m.id,
          projectId: m.project_id,
          title: m.title,
          dueDate: m.due_date ? new Date(m.due_date).toISOString().slice(0, 10) : '',
          status: m.status,
          owner: m.owner,
        })),
        projectItems: itemsRes.rows.map((pi) => ({
          id: pi.id,
          projectId: pi.project_id,
          itemType: pi.item_type,
          title: pi.title,
          description: pi.description,
          status: pi.status,
          severity: pi.severity,
          dueDate: pi.due_date ? new Date(pi.due_date).toISOString().slice(0, 10) : undefined,
        })),
        quotes: quotesRes.rows.map((q) => ({
          id: q.id,
          quoteNumber: q.quote_number,
          companyId: q.company_id,
          projectId: q.project_id,
          title: q.title,
          amountCents: Number(q.amount_cents),
          status: q.status,
          validUntil: q.valid_until ? new Date(q.valid_until).toISOString().slice(0, 10) : '',
          notes: q.notes,
          createdAt: new Date(q.created_at).toISOString(),
        })),
        documents: docsRes.rows.map((d) => mapDocumentRow(d, revsByDoc.get(d.id) ?? [])),
        accounts: accountsRes.rows.map(mapAccountRow),
        invoices: invoicesRes.rows.map(mapInvoiceRow),
        bills: billsRes.rows.map(mapBillRow),
        transactions: txRes.rows.map(mapTransactionRow),
        rules: rulesRes.rows.map(mapRuleRow),
        bankImports: importsRes.rows.map((bi) => ({
          id: bi.id,
          fileName: bi.file_name,
          sourceAccount: bi.source_account,
          accountId: bi.account_id ?? null,
          rowCount: bi.row_count,
          autoCategorizedCount: bi.auto_categorized_count,
          importedBy: bi.imported_by,
          createdAt: new Date(bi.created_at).toISOString(),
        })),
        auditLogs: auditRes.rows.map((a) => ({
          id: String(a.id),
          actorLabel: a.actor_label,
          action: a.action,
          entityType: a.entity_type,
          entityId: a.entity_id,
          summary: a.summary,
          createdAt: new Date(a.created_at).toISOString(),
        })),
        users: usersRes.rows.map((u) => ({
          id: u.id,
          email: u.email,
          fullName: u.full_name,
          role: u.role,
          isActive: u.is_active,
          createdAt: new Date(u.created_at).toISOString(),
        })),
        runtimeInfo: this.getRuntimeInfo(),
      };
    }

    const data = await this.readLocalStore();
    return {
      workspaceSettings: normalizeWorkspaceBranding(data.workspaceSettings),
      companies: data.companies,
      contacts: data.contacts,
      interactions: data.interactions,
      projects: data.projects,
      milestones: data.milestones,
      projectItems: data.projectItems,
      quotes: data.quotes,
      documents: data.documents,
      accounts: data.accounts,
      invoices: data.invoices,
      bills: data.bills,
      transactions: data.transactions,
      rules: data.rules,
      bankImports: data.bankImports,
      auditLogs: data.auditLogs,
      users: data.users.map(({ passwordHash: _ph, ...u }) => u),
      runtimeInfo: this.getRuntimeInfo(),
    };
  }

  private async recordPgAudit(
    executor: { query: Pool['query'] },
    actorLabel: string,
    action: string,
    entityType: string,
    entityId: string,
    summary: string,
  ): Promise<void> {
    await executor.query(
      `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
      [actorLabel, action, entityType, entityId, summary],
    );
  }

  private async fetchDocumentWithRevisions(documentId: string): Promise<EngineeringDocument> {
    const [docRes, revsRes] = await Promise.all([
      this.pgPool!.query('SELECT * FROM documents WHERE id = $1', [documentId]),
      this.pgPool!.query('SELECT * FROM document_revisions WHERE document_id = $1 ORDER BY created_at DESC', [documentId]),
    ]);
    if (docRes.rows.length === 0) throw new Error('Document not found.');
    return mapDocumentRow(docRes.rows[0], revsRes.rows.map(mapDocumentRevisionRow));
  }

  async getBankParseContext(): Promise<{
    accounts: FinancialAccount[];
    rules: CategorizationRule[];
    transactions: Transaction[];
    projects: Project[];
  }> {
    if (this.pgPool) {
      const [accountsRes, rulesRes, txRes, projectsRes] = await Promise.all([
        this.pgPool.query('SELECT * FROM financial_accounts ORDER BY account_type, name'),
        this.pgPool.query('SELECT * FROM categorization_rules ORDER BY priority DESC, confidence_hits DESC'),
        this.pgPool.query('SELECT * FROM transactions ORDER BY tx_date DESC, created_at DESC'),
        this.pgPool.query('SELECT * FROM projects ORDER BY updated_at DESC'),
      ]);
      return {
        accounts: accountsRes.rows.map(mapAccountRow),
        rules: rulesRes.rows.map(mapRuleRow),
        transactions: txRes.rows.map(mapTransactionRow),
        projects: projectsRes.rows.map(mapProjectRow),
      };
    }
    const data = await this.readLocalStore();
    return {
      accounts: data.accounts,
      rules: data.rules,
      transactions: data.transactions,
      projects: data.projects,
    };
  }

  async getFinancialSummaryInput(): Promise<{
    accounts: FinancialAccount[];
    transactions: Transaction[];
    invoices: Invoice[];
    bills: Bill[];
  }> {
    if (this.pgPool) {
      const [accountsRes, txRes, invoicesRes, billsRes] = await Promise.all([
        this.pgPool.query('SELECT * FROM financial_accounts ORDER BY account_type, name'),
        this.pgPool.query('SELECT * FROM transactions ORDER BY tx_date DESC, created_at DESC'),
        this.pgPool.query('SELECT * FROM invoices ORDER BY issued_date DESC'),
        this.pgPool.query('SELECT * FROM bills ORDER BY due_date ASC'),
      ]);
      return {
        accounts: accountsRes.rows.map(mapAccountRow),
        transactions: txRes.rows.map(mapTransactionRow),
        invoices: invoicesRes.rows.map(mapInvoiceRow),
        bills: billsRes.rows.map(mapBillRow),
      };
    }
    const data = await this.readLocalStore();
    return {
      accounts: data.accounts,
      transactions: data.transactions,
      invoices: data.invoices,
      bills: data.bills,
    };
  }

  private async getRulesAndTransactions(): Promise<{
    rules: CategorizationRule[];
    transactions: Transaction[];
  }> {
    if (this.pgPool) {
      const [rulesRes, txRes] = await Promise.all([
        this.pgPool.query('SELECT * FROM categorization_rules ORDER BY priority DESC, confidence_hits DESC'),
        this.pgPool.query('SELECT * FROM transactions ORDER BY tx_date DESC, created_at DESC'),
      ]);
      return {
        rules: rulesRes.rows.map(mapRuleRow),
        transactions: txRes.rows.map(mapTransactionRow),
      };
    }
    const data = await this.readLocalStore();
    return {
      rules: data.rules,
      transactions: data.transactions,
    };
  }

  // ---------------------------------------------------------------------------
  // CRM Mutations
  // ---------------------------------------------------------------------------
  async createCompany(input: Omit<Company, 'id' | 'createdAt'>, actorLabel: string): Promise<Company> {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO companies (id, name, industry, website, pipeline_stage, annual_value_cents, billing_address, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, input.name, input.industry, input.website, input.pipelineStage, input.annualValueCents, input.billingAddress, input.notes, createdAt],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'crm.company_created', 'company', id, `Created customer ${input.name}`],
      );
      return { ...input, id, createdAt };
    }
    return this.withLocalMutation((data) => {
      const company: Company = { ...input, id, createdAt };
      data.companies.unshift(company);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'crm.company_created',
        entityType: 'company',
        entityId: id,
        summary: `Created customer ${input.name}`,
        createdAt,
      });
      return company;
    });
  }

  async createContact(input: Omit<Contact, 'id' | 'createdAt'>): Promise<Contact> {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO contacts (id, company_id, full_name, title, email, phone, is_primary, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, input.companyId, input.fullName, input.title, input.email, input.phone, input.isPrimary, createdAt],
      );
      return { ...input, id, createdAt };
    }
    return this.withLocalMutation((data) => {
      const contact: Contact = { ...input, id, createdAt };
      data.contacts.push(contact);
      return contact;
    });
  }

  async createInteraction(input: Omit<Interaction, 'id' | 'occurredAt'>, actorLabel: string): Promise<Interaction> {
    const id = crypto.randomUUID();
    const occurredAt = new Date().toISOString();
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO interactions (id, company_id, contact_id, project_id, channel, subject, body, occurred_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, input.companyId, input.contactId ?? null, input.projectId ?? null, input.channel, input.subject, input.body, occurredAt, input.createdBy],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'crm.interaction_logged', 'company', input.companyId, `Logged ${input.channel}: ${input.subject}`],
      );
      return { ...input, id, occurredAt };
    }
    return this.withLocalMutation((data) => {
      const interaction: Interaction = { ...input, id, occurredAt };
      data.interactions.unshift(interaction);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'crm.interaction_logged',
        entityType: 'company',
        entityId: input.companyId,
        summary: `Logged ${input.channel}: ${input.subject}`,
        createdAt: occurredAt,
      });
      return interaction;
    });
  }

  async createQuote(input: Omit<Quote, 'id' | 'quoteNumber' | 'createdAt'>, actorLabel: string): Promise<Quote> {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const quoteNumber = `Q-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`;
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO quotes (id, quote_number, company_id, project_id, title, amount_cents, status, valid_until, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, quoteNumber, input.companyId, input.projectId ?? null, input.title, input.amountCents, input.status, input.validUntil || null, input.notes, createdAt],
      );
      await this.recordPgAudit(this.pgPool, actorLabel, 'crm.quote_created', 'quote', id, `Created quote ${quoteNumber}: ${input.title}`);
      return { ...input, id, quoteNumber, createdAt };
    }
    return this.withLocalMutation((data) => {
      const quote: Quote = { ...input, id, quoteNumber, createdAt };
      data.quotes.unshift(quote);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'crm.quote_created',
        entityType: 'quote',
        entityId: id,
        summary: `Created quote ${quoteNumber}: ${input.title}`,
        createdAt,
      });
      return quote;
    });
  }

  // ---------------------------------------------------------------------------
  // Project Mutations
  // ---------------------------------------------------------------------------
  async createProject(
    input: Omit<Project, 'id' | 'code' | 'createdAt' | 'updatedAt' | 'spentCents'>,
    actorLabel: string,
  ): Promise<Project> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    if (this.pgPool) {
      const countRes = await this.pgPool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM projects');
      const code = `PRJ-${101 + Number(countRes.rows[0]?.count ?? '0')}`;
      await this.pgPool.query(
        `INSERT INTO projects (id, code, name, category, status, company_id, budget_cents, spent_cents, deadline, lead_engineer, summary, notes, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12, $13)`,
        [id, code, input.name, input.category, input.status, input.companyId || null, input.budgetCents, input.deadline || null, input.leadEngineer, input.summary, input.notes, now, now],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'project.created', 'project', id, `Created project ${code}: ${input.name}`],
      );
      return { ...input, id, code, spentCents: 0, createdAt: now, updatedAt: now };
    }

    return this.withLocalMutation((data) => {
      const code = `PRJ-${101 + data.projects.length}`;
      const project: Project = {
        ...input,
        id,
        code,
        spentCents: 0,
        createdAt: now,
        updatedAt: now,
      };
      data.projects.unshift(project);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'project.created',
        entityType: 'project',
        entityId: id,
        summary: `Created project ${code}: ${input.name}`,
        createdAt: now,
      });
      return project;
    });
  }

  async updateProjectStatus(projectId: string, status: Project['status'], actorLabel: string): Promise<Project> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const res = await this.pgPool.query(
        `UPDATE projects SET status = $1, updated_at = $2 WHERE id = $3 RETURNING *`,
        [status, now, projectId],
      );
      if (res.rows.length === 0) throw new Error('Project not found.');
      const p = res.rows[0];
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'project.status_updated', 'project', projectId, `Set ${p.code} status to ${status}`],
      );
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        category: p.category,
        status: p.status,
        companyId: p.company_id,
        budgetCents: Number(p.budget_cents),
        spentCents: Number(p.spent_cents),
        deadline: p.deadline ? new Date(p.deadline).toISOString().slice(0, 10) : '',
        leadEngineer: p.lead_engineer,
        summary: p.summary,
        notes: p.notes,
        createdAt: new Date(p.created_at).toISOString(),
        updatedAt: new Date(p.updated_at).toISOString(),
      };
    }

    return this.withLocalMutation((data) => {
      const project = data.projects.find((p) => p.id === projectId);
      if (!project) throw new Error('Project not found.');
      project.status = status;
      project.updatedAt = now;
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'project.status_updated',
        entityType: 'project',
        entityId: projectId,
        summary: `Set ${project.code} status to ${status}`,
        createdAt: now,
      });
      return project;
    });
  }

  async createMilestone(input: Omit<ProjectMilestone, 'id'>): Promise<ProjectMilestone> {
    const id = crypto.randomUUID();
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO project_milestones (id, project_id, title, due_date, status, owner) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, input.projectId, input.title, input.dueDate || null, input.status, input.owner],
      );
      return { ...input, id };
    }
    return this.withLocalMutation((data) => {
      const ms: ProjectMilestone = { ...input, id };
      data.milestones.push(ms);
      return ms;
    });
  }

  async toggleMilestoneStatus(milestoneId: string, status: ProjectMilestone['status']): Promise<ProjectMilestone> {
    if (this.pgPool) {
      const res = await this.pgPool.query(
        `UPDATE project_milestones SET status = $1 WHERE id = $2 RETURNING *`,
        [status, milestoneId],
      );
      if (res.rows.length === 0) throw new Error('Milestone not found.');
      const m = res.rows[0];
      return {
        id: m.id,
        projectId: m.project_id,
        title: m.title,
        dueDate: m.due_date ? new Date(m.due_date).toISOString().slice(0, 10) : '',
        status: m.status,
        owner: m.owner,
      };
    }
    return this.withLocalMutation((data) => {
      const ms = data.milestones.find((m) => m.id === milestoneId);
      if (!ms) throw new Error('Milestone not found.');
      ms.status = status;
      return ms;
    });
  }

  async createProjectItem(input: Omit<ProjectItem, 'id'>): Promise<ProjectItem> {
    const id = crypto.randomUUID();
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO project_items (id, project_id, item_type, title, description, status, severity, due_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, input.projectId, input.itemType, input.title, input.description, input.status, input.severity ?? null, input.dueDate || null],
      );
      return { ...input, id };
    }
    return this.withLocalMutation((data) => {
      const item: ProjectItem = { ...input, id };
      data.projectItems.unshift(item);
      return item;
    });
  }

  // ---------------------------------------------------------------------------
  // Engineering Document Control (Separated File Storage + Revision Control)
  // ---------------------------------------------------------------------------
  async createDocument(input: CreateDocumentInput): Promise<EngineeringDocument> {
    const docId = crypto.randomUUID();
    const revId = crypto.randomUUID();
    const now = new Date().toISOString();
    const blob = await this.saveDocumentBlob(input.fileName, input.fileBase64);

    const revision: DocumentRevision = {
      id: revId,
      documentId: docId,
      revisionCode: 'A',
      releaseState: 'Draft',
      fileName: input.fileName,
      mimeType: input.mimeType || 'application/octet-stream',
      fileSizeBytes: blob.sizeBytes,
      sha256Checksum: blob.sha256,
      storageKey: blob.storageKey,
      previewUrl: `/api/v1/documents/files/${encodeURIComponent(blob.storageKey)}`,
      changeNote: input.changeNote || 'Initial revision upload',
      approvedBy: null,
      approvedAt: null,
      uploadedBy: input.uploadedBy,
      createdAt: now,
    };

    const doc: EngineeringDocument = {
      id: docId,
      docNumber: input.docNumber,
      title: input.title,
      docType: input.docType,
      projectId: input.projectId,
      companyId: input.companyId,
      currentRevision: 'A',
      releaseState: 'Draft',
      tags: input.tags,
      description: input.description,
      revisions: [revision],
      createdAt: now,
      updatedAt: now,
    };

    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO documents (id, doc_number, title, doc_type, project_id, company_id, current_revision, release_state, tags, description, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'A', 'Draft', $7, $8, $9, $10)`,
          [docId, input.docNumber, input.title, input.docType, input.projectId || null, input.companyId || null, input.tags, input.description, now, now],
        );
        await client.query(
          `INSERT INTO document_revisions (id, document_id, revision_code, release_state, file_name, mime_type, file_size_bytes, sha256_checksum, storage_key, change_note, uploaded_by, created_at)
           VALUES ($1, $2, 'A', 'Draft', $3, $4, $5, $6, $7, $8, $9, $10)`,
          [revId, docId, input.fileName, revision.mimeType, blob.sizeBytes, blob.sha256, blob.storageKey, revision.changeNote, input.uploadedBy, now],
        );
        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [input.uploadedBy, 'document.created', 'document', docId, `Registered ${input.docNumber} Rev A (${input.title})`],
        );
        await client.query('COMMIT');
        return doc;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return this.withLocalMutation((data) => {
      data.documents.unshift(doc);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel: input.uploadedBy,
        action: 'document.created',
        entityType: 'document',
        entityId: docId,
        summary: `Registered ${input.docNumber} Rev A (${input.title})`,
        createdAt: now,
      });
      return doc;
    });
  }

  async addDocumentRevision(input: AddRevisionInput): Promise<EngineeringDocument> {
    const now = new Date().toISOString();
    const revId = crypto.randomUUID();
    const blob = await this.saveDocumentBlob(input.fileName, input.fileBase64);

    if (this.pgPool) {
      const docRes = await this.pgPool.query('SELECT * FROM documents WHERE id = $1', [input.documentId]);
      if (docRes.rows.length === 0) throw new Error('Document not found.');
      const doc = docRes.rows[0];
      const nextRev = nextRevisionLetter(doc.current_revision);
      await this.pgPool.query(
        `INSERT INTO document_revisions (id, document_id, revision_code, release_state, file_name, mime_type, file_size_bytes, sha256_checksum, storage_key, change_note, uploaded_by, created_at)
         VALUES ($1, $2, $3, 'Draft', $4, $5, $6, $7, $8, $9, $10, $11)`,
        [revId, input.documentId, nextRev, input.fileName, input.mimeType || 'application/octet-stream', blob.sizeBytes, blob.sha256, blob.storageKey, input.changeNote, input.uploadedBy, now],
      );
      await this.pgPool.query(
        `UPDATE documents SET current_revision = $1, release_state = 'Draft', updated_at = $2 WHERE id = $3`,
        [nextRev, now, input.documentId],
      );
      await this.recordPgAudit(this.pgPool, input.uploadedBy, 'document.revision_added', 'document', input.documentId, `Created ${doc.doc_number} Rev ${nextRev}`);
      return this.fetchDocumentWithRevisions(input.documentId);
    }

    return this.withLocalMutation((data) => {
      const doc = data.documents.find((d) => d.id === input.documentId);
      if (!doc) throw new Error('Document not found.');
      const nextRev = nextRevisionLetter(doc.currentRevision);
      const revision: DocumentRevision = {
        id: revId,
        documentId: doc.id,
        revisionCode: nextRev,
        releaseState: 'Draft',
        fileName: input.fileName,
        mimeType: input.mimeType || 'application/octet-stream',
        fileSizeBytes: blob.sizeBytes,
        sha256Checksum: blob.sha256,
        storageKey: blob.storageKey,
        previewUrl: `/api/v1/documents/files/${encodeURIComponent(blob.storageKey)}`,
        changeNote: input.changeNote,
        approvedBy: null,
        approvedAt: null,
        uploadedBy: input.uploadedBy,
        createdAt: now,
      };
      doc.revisions.unshift(revision);
      doc.currentRevision = nextRev;
      doc.releaseState = 'Draft';
      doc.updatedAt = now;
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel: input.uploadedBy,
        action: 'document.revision_added',
        entityType: 'document',
        entityId: doc.id,
        summary: `Created ${doc.docNumber} Rev ${nextRev}`,
        createdAt: now,
      });
      return doc;
    });
  }

  async updateDocumentReleaseState(documentId: string, releaseState: ReleaseState, actorLabel: string): Promise<EngineeringDocument> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const docRes = await this.pgPool.query('SELECT * FROM documents WHERE id = $1', [documentId]);
      if (docRes.rows.length === 0) throw new Error('Document not found.');
      const doc = docRes.rows[0];
      await this.pgPool.query(`UPDATE documents SET release_state = $1, updated_at = $2 WHERE id = $3`, [releaseState, now, documentId]);
      await this.pgPool.query(
        `UPDATE document_revisions SET release_state = $1, approved_by = $2, approved_at = $3 WHERE document_id = $4 AND revision_code = $5`,
        [releaseState, releaseState === 'Released' ? actorLabel : null, releaseState === 'Released' ? now : null, documentId, doc.current_revision],
      );
      await this.recordPgAudit(this.pgPool, actorLabel, 'document.state_changed', 'document', documentId, `${doc.doc_number} Rev ${doc.current_revision} marked ${releaseState}`);
      return this.fetchDocumentWithRevisions(documentId);
    }

    return this.withLocalMutation((data) => {
      const doc = data.documents.find((d) => d.id === documentId);
      if (!doc) throw new Error('Document not found.');
      doc.releaseState = releaseState;
      doc.updatedAt = now;
      const currentRev = doc.revisions.find((r) => r.revisionCode === doc.currentRevision);
      if (currentRev) {
        currentRev.releaseState = releaseState;
        if (releaseState === 'Released') {
          currentRev.approvedBy = actorLabel;
          currentRev.approvedAt = now;
        }
      }
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'document.state_changed',
        entityType: 'document',
        entityId: doc.id,
        summary: `${doc.docNumber} Rev ${doc.currentRevision} marked ${releaseState}`,
        createdAt: now,
      });
      return doc;
    });
  }

  // ---------------------------------------------------------------------------
  // Financial Accounts CRUD
  // ---------------------------------------------------------------------------
  async createFinancialAccount(
    input: {
      name: string;
      accountType: FinancialAccount['accountType'];
      institution: string;
      last4?: string;
      balanceCents: number;
    },
    actorLabel: string,
  ): Promise<FinancialAccount> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const cleanLast4 = (input.last4 ?? '').replace(/\D/g, '').slice(-4);
    const account: FinancialAccount = {
      id,
      name: input.name.trim(),
      accountType: input.accountType,
      institution: input.institution.trim(),
      last4: cleanLast4,
      balanceCents: Math.round(input.balanceCents),
      updatedAt: now,
    };

    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO financial_accounts (id, name, account_type, institution, last4, balance_cents, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [account.id, account.name, account.accountType, account.institution, account.last4, account.balanceCents, now],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'financial.account_created', 'account', account.id, `Created ${account.accountType} account ${account.name}`],
      );
      return account;
    }

    return this.withLocalMutation((data) => {
      data.accounts.push(account);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'financial.account_created',
        entityType: 'account',
        entityId: account.id,
        summary: `Created ${account.accountType} account ${account.name}`,
        createdAt: now,
      });
      return account;
    });
  }

  async updateFinancialAccount(
    accountId: string,
    patch: {
      name: string;
      accountType: FinancialAccount['accountType'];
      institution: string;
      last4?: string;
      balanceCents: number;
    },
    actorLabel: string,
  ): Promise<FinancialAccount> {
    const now = new Date().toISOString();
    const cleanLast4 = (patch.last4 ?? '').replace(/\D/g, '').slice(-4);
    if (this.pgPool) {
      const res = await this.pgPool.query(
        `UPDATE financial_accounts
         SET name = $1, account_type = $2, institution = $3, last4 = $4, balance_cents = $5, updated_at = $6
         WHERE id = $7
         RETURNING *`,
        [patch.name.trim(), patch.accountType, patch.institution.trim(), cleanLast4, Math.round(patch.balanceCents), now, accountId],
      );
      if (res.rows.length === 0) throw new Error('Account not found.');
      const a = res.rows[0];
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'financial.account_updated', 'account', accountId, `Updated account ${patch.name.trim()}`],
      );
      return {
        id: a.id,
        name: a.name,
        accountType: a.account_type,
        institution: a.institution,
        last4: a.last4 ?? '',
        balanceCents: Number(a.balance_cents),
        updatedAt: new Date(a.updated_at).toISOString(),
      };
    }

    return this.withLocalMutation((data) => {
      const acc = data.accounts.find((a) => a.id === accountId);
      if (!acc) throw new Error('Account not found.');
      acc.name = patch.name.trim();
      acc.accountType = patch.accountType;
      acc.institution = patch.institution.trim();
      acc.last4 = cleanLast4;
      acc.balanceCents = Math.round(patch.balanceCents);
      acc.updatedAt = now;
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'financial.account_updated',
        entityType: 'account',
        entityId: accountId,
        summary: `Updated account ${acc.name}`,
        createdAt: now,
      });
      return acc;
    });
  }

  async deleteFinancialAccount(accountId: string, actorLabel: string): Promise<void> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const txCheck = await this.pgPool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM transactions WHERE account_id = $1',
        [accountId],
      );
      if (Number(txCheck.rows[0]?.count ?? '0') > 0) {
        throw new Error('Delete or reset transactions linked to this account before deleting the account.');
      }
      const del = await this.pgPool.query('DELETE FROM financial_accounts WHERE id = $1 RETURNING name', [accountId]);
      if (del.rows.length === 0) throw new Error('Account not found.');
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'financial.account_deleted', 'account', accountId, `Deleted account ${del.rows[0].name}`],
      );
      return;
    }

    await this.withLocalMutation((data) => {
      if (data.transactions.some((t) => t.accountId === accountId)) {
        throw new Error('Delete or reset transactions linked to this account before deleting the account.');
      }
      const target = data.accounts.find((a) => a.id === accountId);
      if (!target) throw new Error('Account not found.');
      data.accounts = data.accounts.filter((a) => a.id !== accountId);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'financial.account_deleted',
        entityType: 'account',
        entityId: accountId,
        summary: `Deleted account ${target.name}`,
        createdAt: now,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Bank Import Automation & Financials
  // ---------------------------------------------------------------------------
  async commitBankImport(input: {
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
      confidenceLevel?: Transaction['confidenceLevel'];
      reviewStatus?: Transaction['reviewStatus'];
      confidenceReason?: string;
    }>;
    importedBy: string;
  }): Promise<{ importedCount: number; rulesLearnedCount: number; transfersLinkedCount: number }> {
    const now = new Date().toISOString();
    const importId = crypto.randomUUID();
    let rulesLearnedCount = 0;
    let transfersLinkedCount = 0;

    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        const autoCount = input.rows.filter((r) => r.matchedRuleId !== null || r.matchedTransferId).length;
        await client.query(
          `INSERT INTO bank_imports (id, file_name, source_account, account_id, row_count, auto_categorized_count, imported_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [importId, input.fileName, input.sourceAccount, input.accountId, input.rows.length, autoCount, input.importedBy, now],
        );

        let insertedCount = 0;
        let accountBalanceDelta = 0;

        for (const r of input.rows) {
          let ruleId = r.matchedRuleId;
          if (r.learnRule && r.vendorName.trim().length > 1 && r.txType !== 'Transfer' && r.txType !== 'Income') {
            const existingRuleRes = await client.query<{ id: string }>(
              `SELECT id FROM categorization_rules
               WHERE LOWER(vendor_pattern) = LOWER($1) AND account_id IS NOT DISTINCT FROM $2
               LIMIT 1`,
              [r.vendorName, input.accountId],
            );
            if (existingRuleRes.rows[0]) {
              ruleId = existingRuleRes.rows[0].id;
              await client.query(
                `UPDATE categorization_rules
                 SET category = $1, tx_type = $2, is_tax_deductible = $3, tax_flag = $4, confidence_hits = confidence_hits + 1, updated_at = NOW()
                 WHERE id = $5`,
                [r.category, r.txType, r.isTaxDeductible, r.taxFlag, ruleId],
              );
            } else {
              const insRule = await client.query<{ id: string }>(
                `INSERT INTO categorization_rules (vendor_pattern, match_mode, normalized_vendor, category, tx_type, is_tax_deductible, tax_flag, account_id, direction, priority, confidence_hits, explanation)
                 VALUES ($1, 'contains', $2, $3, $4, $5, $6, $7, $8, 100, 1, $9)
                 RETURNING id`,
                [
                  r.vendorName,
                  r.vendorName,
                  r.category,
                  r.txType,
                  r.isTaxDeductible,
                  r.taxFlag,
                  input.accountId,
                  r.amountCents < 0 ? 'outflow' : 'inflow',
                  `Learned from ${input.fileName}`,
                ],
              );
              ruleId = insRule.rows[0]?.id ?? ruleId;
            }
            rulesLearnedCount += 1;
          } else if (ruleId) {
            await client.query(
              `UPDATE categorization_rules SET confidence_hits = confidence_hits + 1, updated_at = NOW() WHERE id = $1`,
              [ruleId],
            );
          }

          const newTxId = crypto.randomUUID();
          const partnerId = r.matchedTransferId ?? null;
          const normalized = normalizeTaxFlagForType(r.txType, r.taxFlag, r.isTaxDeductible, r.amountCents);
          const confLevel = partnerId ? 'high' : r.confidenceLevel ?? (ruleId ? 'high' : 'medium');
          const revStatus = partnerId ? 'verified' : r.reviewStatus ?? (ruleId ? 'verified' : 'ok');
          const confReason = r.confidenceReason ?? (partnerId ? 'Linked cross-account transfer' : '');
          const insertRes = await client.query<{ id: string }>(
            `INSERT INTO transactions (id, import_id, account_id, project_id, tx_date, raw_description, vendor_name, amount_cents, tx_type, category, is_tax_deductible, tax_flag, is_recurring, match_reason, rule_id, transfer_pair_id, confidence_level, review_status, confidence_reason, status, dedupe_hash, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
             ON CONFLICT (dedupe_hash) DO NOTHING
             RETURNING id`,
            [
              newTxId,
              importId,
              input.accountId,
              r.txType === 'Transfer' || r.txType === 'Equity' || r.txType === 'Liability' ? null : r.projectId,
              r.txDate,
              r.rawDescription,
              r.vendorName,
              r.amountCents,
              r.txType,
              r.category,
              normalized.isTaxDeductible,
              normalized.taxFlag,
              r.isRecurring,
              r.matchReason,
              ruleId,
              partnerId,
              confLevel,
              revStatus,
              confReason,
              partnerId ? 'Reconciled' : 'Approved',
              r.dedupeHash,
              now,
            ],
          );

          if (insertRes.rows.length > 0) {
            insertedCount += 1;
            accountBalanceDelta += r.amountCents;

            if (partnerId) {
              const partnerPrev = await client.query<{ project_id: string | null; tx_type: string; amount_cents: string }>(
                `SELECT project_id, tx_type, amount_cents FROM transactions WHERE id = $1`,
                [partnerId],
              );
              const prev = partnerPrev.rows[0];
              if (prev && prev.project_id && prev.tx_type === 'Expense') {
                await client.query(
                  `UPDATE projects SET spent_cents = GREATEST(0, spent_cents - $1), updated_at = NOW() WHERE id = $2`,
                  [Math.abs(Number(prev.amount_cents)), prev.project_id],
                );
              }
              await client.query(
                `UPDATE transactions
                 SET transfer_pair_id = $1, tx_type = 'Transfer', category = $2, is_tax_deductible = FALSE, tax_flag = 'None', project_id = NULL, confidence_level = 'high', review_status = 'verified', confidence_reason = 'Linked cross-account transfer', status = 'Reconciled'
                 WHERE id = $3`,
                [newTxId, r.category, partnerId],
              );
              transfersLinkedCount += 1;
            }

            if (r.projectId && r.txType === 'Expense') {
              await client.query(
                `UPDATE projects SET spent_cents = spent_cents + $1, updated_at = NOW() WHERE id = $2`,
                [Math.abs(r.amountCents), r.projectId],
              );
            }
          }
        }

        if (input.accountId && accountBalanceDelta !== 0) {
          await client.query(
            `UPDATE financial_accounts SET balance_cents = balance_cents + $1, updated_at = NOW() WHERE id = $2`,
            [accountBalanceDelta, input.accountId],
          );
        }

        await client.query(
          `UPDATE bank_imports SET row_count = $1 WHERE id = $2`,
          [insertedCount, importId],
        );

        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [
            input.importedBy,
            'bank.import_committed',
            'bank_import',
            importId,
            `Imported ${insertedCount} transactions from ${input.fileName} (${transfersLinkedCount} linked transfers)`,
          ],
        );
        await client.query('COMMIT');
        return { importedCount: insertedCount, rulesLearnedCount, transfersLinkedCount };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return this.withLocalMutation((data) => {
      const existingHashes = new Set(data.transactions.map((t) => t.dedupeHash).filter(Boolean));
      let importedCount = 0;
      let accountBalanceDelta = 0;

      for (const r of input.rows) {
        if (existingHashes.has(r.dedupeHash)) continue;
        let ruleId = r.matchedRuleId;

        if (r.learnRule && r.vendorName.trim().length > 1 && r.txType !== 'Transfer' && r.txType !== 'Income') {
          const existingRule = data.rules.find(
            (rule) =>
              rule.vendorPattern.toLowerCase() === r.vendorName.toLowerCase() &&
              (rule.accountId ?? null) === (input.accountId ?? null),
          );
          if (existingRule) {
            existingRule.category = r.category;
            existingRule.txType = r.txType;
            existingRule.isTaxDeductible = r.isTaxDeductible;
            existingRule.taxFlag = r.taxFlag;
            existingRule.confidenceHits += 1;
            ruleId = existingRule.id;
          } else {
            const newRule: CategorizationRule = {
              id: crypto.randomUUID(),
              vendorPattern: r.vendorName,
              matchMode: 'contains',
              normalizedVendor: r.vendorName,
              category: r.category,
              txType: r.txType,
              isTaxDeductible: r.isTaxDeductible,
              taxFlag: r.taxFlag,
              accountId: input.accountId,
              direction: r.amountCents < 0 ? 'outflow' : 'inflow',
              priority: 100,
              confidenceHits: 1,
              explanation: `Learned from ${input.fileName}`,
              isActive: true,
              createdAt: now,
            };
            data.rules.unshift(newRule);
            ruleId = newRule.id;
          }
          rulesLearnedCount += 1;
        } else if (ruleId) {
          const matchedRule = data.rules.find((rule) => rule.id === ruleId);
          if (matchedRule) matchedRule.confidenceHits += 1;
        }

        const newTxId = crypto.randomUUID();
        const partnerId = r.matchedTransferId ?? null;
        const normalized = normalizeTaxFlagForType(r.txType, r.taxFlag, r.isTaxDeductible, r.amountCents);
        const tx: Transaction = {
          id: newTxId,
          importId,
          accountId: input.accountId,
          projectId: r.txType === 'Transfer' || r.txType === 'Equity' || r.txType === 'Liability' ? null : r.projectId,
          companyId: null,
          txDate: r.txDate,
          rawDescription: r.rawDescription,
          vendorName: r.vendorName,
          amountCents: r.amountCents,
          txType: r.txType,
          category: r.category,
          isTaxDeductible: normalized.isTaxDeductible,
          taxFlag: normalized.taxFlag,
          isRecurring: r.isRecurring,
          matchReason: r.matchReason,
          ruleId,
          transferPairId: partnerId,
          confidenceLevel: partnerId ? 'high' : r.confidenceLevel ?? (ruleId ? 'high' : 'medium'),
          reviewStatus: partnerId ? 'verified' : r.reviewStatus ?? (ruleId ? 'verified' : 'ok'),
          confidenceReason: r.confidenceReason ?? (partnerId ? 'Linked cross-account transfer' : ''),
          status: partnerId ? 'Reconciled' : 'Approved',
          dedupeHash: r.dedupeHash,
          createdAt: now,
        };

        if (partnerId) {
          const partner = data.transactions.find((t) => t.id === partnerId);
          if (partner) {
            if (partner.projectId && partner.txType === 'Expense') {
              const prevProj = data.projects.find((p) => p.id === partner.projectId);
              if (prevProj) {
                prevProj.spentCents = Math.max(0, prevProj.spentCents - Math.abs(partner.amountCents));
              }
            }
            partner.transferPairId = newTxId;
            partner.txType = 'Transfer';
            partner.category = r.category;
            partner.isTaxDeductible = false;
            partner.taxFlag = 'None';
            partner.projectId = null;
            partner.confidenceLevel = 'high';
            partner.reviewStatus = 'verified';
            partner.confidenceReason = 'Linked cross-account transfer';
            partner.status = 'Reconciled';
            transfersLinkedCount += 1;
          }
        }

        data.transactions.unshift(tx);
        existingHashes.add(r.dedupeHash);
        importedCount += 1;
        accountBalanceDelta += r.amountCents;

        if (r.projectId && r.txType === 'Expense') {
          const proj = data.projects.find((p) => p.id === r.projectId);
          if (proj) proj.spentCents += Math.abs(r.amountCents);
        }
      }

      if (input.accountId && accountBalanceDelta !== 0) {
        const acc = data.accounts.find((a) => a.id === input.accountId);
        if (acc) {
          acc.balanceCents += accountBalanceDelta;
          acc.updatedAt = now;
        }
      }

      data.bankImports.unshift({
        id: importId,
        fileName: input.fileName,
        sourceAccount: input.sourceAccount,
        accountId: input.accountId,
        rowCount: importedCount,
        autoCategorizedCount: input.rows.filter((r) => r.matchedRuleId !== null || r.matchedTransferId).length,
        importedBy: input.importedBy,
        createdAt: now,
      });

      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel: input.importedBy,
        action: 'bank.import_committed',
        entityType: 'bank_import',
        entityId: importId,
        summary: `Imported ${importedCount} transactions from ${input.fileName} (${transfersLinkedCount} linked transfers, ${rulesLearnedCount} rules updated)`,
        createdAt: now,
      });

      return { importedCount, rulesLearnedCount, transfersLinkedCount };
    });
  }

  // ---------------------------------------------------------------------------
  // Categorization Rules CRUD & Retroactive Re-Apply
  // ---------------------------------------------------------------------------
  async createRule(
    input: {
      vendorPattern: string;
      matchMode: NonNullable<CategorizationRule['matchMode']>;
      normalizedVendor: string;
      category: string;
      txType: Transaction['txType'];
      isTaxDeductible: boolean;
      taxFlag: Transaction['taxFlag'];
      accountId?: string | null;
      direction?: NonNullable<CategorizationRule['direction']>;
      minAmountCents?: number | null;
      maxAmountCents?: number | null;
      projectId?: string | null;
      priority?: number;
      explanation?: string;
    },
    actorLabel: string,
  ): Promise<CategorizationRule> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const normalized = normalizeTaxFlagForType(input.txType, input.taxFlag, input.isTaxDeductible);
    const rule: CategorizationRule = {
      id,
      vendorPattern: input.vendorPattern.trim(),
      matchMode: input.matchMode || 'contains',
      normalizedVendor: input.normalizedVendor.trim() || input.vendorPattern.trim(),
      category: input.category,
      txType: input.txType,
      isTaxDeductible: normalized.isTaxDeductible,
      taxFlag: normalized.taxFlag,
      accountId: input.accountId || null,
      direction: input.direction || 'any',
      minAmountCents: input.minAmountCents ?? null,
      maxAmountCents: input.maxAmountCents ?? null,
      projectId: input.projectId || null,
      priority: input.priority ?? 150,
      confidenceHits: 0,
      explanation: input.explanation?.trim() || `Custom rule created by ${actorLabel}`,
      isActive: true,
      createdAt: now,
    };

    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO categorization_rules (id, vendor_pattern, match_mode, normalized_vendor, category, tx_type, is_tax_deductible, tax_flag, account_id, direction, min_amount_cents, max_amount_cents, project_id, priority, confidence_hits, explanation, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 0, $15, TRUE, $16, $16)`,
        [
          rule.id,
          rule.vendorPattern,
          rule.matchMode,
          rule.normalizedVendor,
          rule.category,
          rule.txType,
          rule.isTaxDeductible,
          rule.taxFlag,
          rule.accountId,
          rule.direction,
          rule.minAmountCents,
          rule.maxAmountCents,
          rule.projectId,
          rule.priority,
          rule.explanation,
          now,
        ],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'bank.rule_created', 'rule', rule.id, `Created rule "${rule.normalizedVendor}" → ${rule.category}`],
      );
      return rule;
    }

    return this.withLocalMutation((data) => {
      data.rules.unshift(rule);
      data.rules.sort((a, b) => (b.priority ?? 100) - (a.priority ?? 100) || b.confidenceHits - a.confidenceHits);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.rule_created',
        entityType: 'rule',
        entityId: rule.id,
        summary: `Created rule "${rule.normalizedVendor}" → ${rule.category}`,
        createdAt: now,
      });
      return rule;
    });
  }

  async updateRule(
    ruleId: string,
    patch: Partial<{
      isActive: boolean;
      vendorPattern: string;
      matchMode: NonNullable<CategorizationRule['matchMode']>;
      normalizedVendor: string;
      category: string;
      txType: Transaction['txType'];
      isTaxDeductible: boolean;
      taxFlag: Transaction['taxFlag'];
      accountId: string | null;
      direction: NonNullable<CategorizationRule['direction']>;
      minAmountCents: number | null;
      maxAmountCents: number | null;
      projectId: string | null;
      priority: number;
      explanation: string;
    }>,
    actorLabel: string,
  ): Promise<CategorizationRule> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const existingRes = await this.pgPool.query('SELECT * FROM categorization_rules WHERE id = $1', [ruleId]);
      if (existingRes.rows.length === 0) throw new Error('Rule not found.');
      const cur = existingRes.rows[0];
      const nextTxType = patch.txType ?? cur.tx_type;
      const normalized = normalizeTaxFlagForType(
        nextTxType,
        patch.taxFlag ?? cur.tax_flag,
        patch.isTaxDeductible ?? cur.is_tax_deductible,
      );
      const nextIsDed = normalized.isTaxDeductible;
      const nextFlag = normalized.taxFlag;
      const res = await this.pgPool.query(
        `UPDATE categorization_rules
         SET vendor_pattern = $1,
             match_mode = $2,
             normalized_vendor = $3,
             category = $4,
             tx_type = $5,
             is_tax_deductible = $6,
             tax_flag = $7,
             account_id = $8,
             direction = $9,
             min_amount_cents = $10,
             max_amount_cents = $11,
             project_id = $12,
             priority = $13,
             explanation = $14,
             is_active = $15,
             updated_at = NOW()
         WHERE id = $16
         RETURNING *`,
        [
          patch.vendorPattern !== undefined ? patch.vendorPattern.trim() : cur.vendor_pattern,
          patch.matchMode ?? cur.match_mode ?? 'contains',
          patch.normalizedVendor !== undefined ? patch.normalizedVendor.trim() : cur.normalized_vendor,
          patch.category ?? cur.category,
          nextTxType,
          nextIsDed,
          nextFlag,
          patch.accountId !== undefined ? patch.accountId : cur.account_id,
          patch.direction ?? cur.direction ?? 'any',
          patch.minAmountCents !== undefined ? patch.minAmountCents : cur.min_amount_cents,
          patch.maxAmountCents !== undefined ? patch.maxAmountCents : cur.max_amount_cents,
          patch.projectId !== undefined ? patch.projectId : cur.project_id,
          patch.priority ?? cur.priority ?? 100,
          patch.explanation !== undefined ? patch.explanation.trim() : cur.explanation,
          patch.isActive !== undefined ? patch.isActive : cur.is_active,
          ruleId,
        ],
      );
      const r = res.rows[0];
      return {
        id: r.id,
        vendorPattern: r.vendor_pattern,
        matchMode: r.match_mode ?? 'contains',
        normalizedVendor: r.normalized_vendor,
        category: r.category,
        txType: r.tx_type,
        isTaxDeductible: r.is_tax_deductible,
        taxFlag: r.tax_flag,
        accountId: r.account_id ?? null,
        direction: r.direction ?? 'any',
        minAmountCents: r.min_amount_cents != null ? Number(r.min_amount_cents) : null,
        maxAmountCents: r.max_amount_cents != null ? Number(r.max_amount_cents) : null,
        projectId: r.project_id ?? null,
        priority: r.priority ?? 100,
        confidenceHits: r.confidence_hits,
        explanation: r.explanation,
        isActive: r.is_active,
        createdAt: new Date(r.created_at).toISOString(),
      };
    }

    return this.withLocalMutation((data) => {
      const rule = data.rules.find((r) => r.id === ruleId);
      if (!rule) throw new Error('Rule not found.');
      if (patch.vendorPattern !== undefined) rule.vendorPattern = patch.vendorPattern.trim();
      if (patch.matchMode !== undefined) rule.matchMode = patch.matchMode;
      if (patch.normalizedVendor !== undefined) rule.normalizedVendor = patch.normalizedVendor.trim();
      if (patch.category !== undefined) rule.category = patch.category;
      if (patch.txType !== undefined) rule.txType = patch.txType;
      if (patch.isTaxDeductible !== undefined) rule.isTaxDeductible = patch.isTaxDeductible;
      if (patch.taxFlag !== undefined) rule.taxFlag = patch.taxFlag;
      if (patch.accountId !== undefined) rule.accountId = patch.accountId;
      if (patch.direction !== undefined) rule.direction = patch.direction;
      if (patch.minAmountCents !== undefined) rule.minAmountCents = patch.minAmountCents;
      if (patch.maxAmountCents !== undefined) rule.maxAmountCents = patch.maxAmountCents;
      if (patch.projectId !== undefined) rule.projectId = patch.projectId;
      if (patch.priority !== undefined) rule.priority = patch.priority;
      if (patch.explanation !== undefined) rule.explanation = patch.explanation.trim();
      if (patch.isActive !== undefined) rule.isActive = patch.isActive;
      const normalized = normalizeTaxFlagForType(rule.txType, rule.taxFlag, rule.isTaxDeductible);
      rule.isTaxDeductible = normalized.isTaxDeductible;
      rule.taxFlag = normalized.taxFlag;
      data.rules.sort((a, b) => (b.priority ?? 100) - (a.priority ?? 100) || b.confidenceHits - a.confidenceHits);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.rule_updated',
        entityType: 'rule',
        entityId: ruleId,
        summary: `Updated rule "${rule.normalizedVendor}"`,
        createdAt: now,
      });
      return rule;
    });
  }

  async deleteRule(ruleId: string, actorLabel: string): Promise<void> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const del = await this.pgPool.query('DELETE FROM categorization_rules WHERE id = $1 RETURNING normalized_vendor', [ruleId]);
      if (del.rows.length === 0) throw new Error('Rule not found.');
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'bank.rule_deleted', 'rule', ruleId, `Deleted categorization rule "${del.rows[0].normalized_vendor}"`],
      );
      return;
    }

    await this.withLocalMutation((data) => {
      const target = data.rules.find((r) => r.id === ruleId);
      if (!target) throw new Error('Rule not found.');
      data.rules = data.rules.filter((r) => r.id !== ruleId);
      for (const tx of data.transactions) {
        if (tx.ruleId === ruleId) tx.ruleId = null;
      }
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.rule_deleted',
        entityType: 'rule',
        entityId: ruleId,
        summary: `Deleted categorization rule "${target.normalizedVendor}"`,
        createdAt: now,
      });
    });
  }

  async applyRulesToLedger(actorLabel: string): Promise<{ updatedCount: number }> {
    const { rules, transactions } = await this.getRulesAndTransactions();
    const sortedRules = [...rules].sort(
      (a, b) => (b.priority ?? 100) - (a.priority ?? 100) || b.confidenceHits - a.confidenceHits,
    );

    const updates: Array<{ tx: Transaction; matched: CategorizationRule }> = [];
    for (const tx of transactions) {
      if (tx.txType === 'Transfer' && tx.transferPairId) continue;
      const matched = sortedRules.find((rule) =>
        matchesCategorizationRule(rule, tx.rawDescription, tx.vendorName, tx.amountCents, tx.accountId),
      );
      if (!matched) continue;
      const normalized = normalizeTaxFlagForType(matched.txType, matched.taxFlag, matched.isTaxDeductible, tx.amountCents);
      const nextIsDed = normalized.isTaxDeductible;
      const nextFlag = normalized.taxFlag;
      if (
        tx.category !== matched.category ||
        tx.txType !== matched.txType ||
        tx.taxFlag !== nextFlag ||
        tx.isTaxDeductible !== nextIsDed ||
        tx.vendorName !== matched.normalizedVendor ||
        tx.ruleId !== matched.id ||
        tx.reviewStatus !== 'verified'
      ) {
        updates.push({ tx, matched });
      }
    }

    if (updates.length === 0) return { updatedCount: 0 };
    const now = new Date().toISOString();

    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        for (const { tx, matched } of updates) {
          const normalized = normalizeTaxFlagForType(matched.txType, matched.taxFlag, matched.isTaxDeductible, tx.amountCents);
          const nextIsDed = normalized.isTaxDeductible;
          const nextFlag = normalized.taxFlag;
          const nextProjectId = matched.projectId ?? tx.projectId ?? null;
          await client.query(
            `UPDATE transactions
             SET vendor_name = $1, category = $2, tx_type = $3, is_tax_deductible = $4, tax_flag = $5, project_id = $6, rule_id = $7, match_reason = $8, confidence_level = 'high', review_status = 'verified', confidence_reason = $10
             WHERE id = $9`,
            [
              matched.normalizedVendor,
              matched.category,
              matched.txType,
              nextIsDed,
              nextFlag,
              nextProjectId,
              matched.id,
              `Applied rule "${matched.normalizedVendor}"`,
              tx.id,
              `Matched custom rule "${matched.normalizedVendor}"`,
            ],
          );
        }
        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [actorLabel, 'bank.rules_reapplied', 'rule', 'batch', `Re-applied active rules to ${updates.length} transactions`],
        );
        await client.query('COMMIT');
        return { updatedCount: updates.length };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return this.withLocalMutation((data) => {
      const updateMap = new Map(updates.map((u) => [u.tx.id, u.matched]));
      for (const tx of data.transactions) {
        const matched = updateMap.get(tx.id);
        if (!matched) continue;
        const normalized = normalizeTaxFlagForType(matched.txType, matched.taxFlag, matched.isTaxDeductible, tx.amountCents);
        tx.vendorName = matched.normalizedVendor;
        tx.category = matched.category;
        tx.txType = matched.txType;
        tx.isTaxDeductible = normalized.isTaxDeductible;
        tx.taxFlag = normalized.taxFlag;
        if (matched.projectId) tx.projectId = matched.projectId;
        tx.ruleId = matched.id;
        tx.confidenceLevel = 'high';
        tx.reviewStatus = 'verified';
        tx.confidenceReason = `Matched custom rule "${matched.normalizedVendor}"`;
        tx.matchReason = `Applied rule "${matched.normalizedVendor}"`;
      }
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.rules_reapplied',
        entityType: 'rule',
        entityId: 'batch',
        summary: `Re-applied active rules to ${updates.length} transactions`,
        createdAt: now,
      });
      return { updatedCount: updates.length };
    });
  }

  // ---------------------------------------------------------------------------
  // Transaction Edits, Single/Batch Deletion & Clean Ledger Reset
  // ---------------------------------------------------------------------------
  async updateTransactionCategory(
    txId: string,
    patch: {
      category: string;
      taxFlag: Transaction['taxFlag'];
      isTaxDeductible: boolean;
      txType?: Transaction['txType'];
      accountId?: string | null;
      projectId?: string | null;
      confidenceLevel?: Transaction['confidenceLevel'];
      reviewStatus?: Transaction['reviewStatus'];
      confidenceReason?: string;
    },
    actorLabel: string,
  ): Promise<void> {
    if (this.pgPool) {
      const existingRes = await this.pgPool.query('SELECT * FROM transactions WHERE id = $1', [txId]);
      if (existingRes.rows.length === 0) throw new Error('Transaction not found.');
      const cur = existingRes.rows[0];
      const nextTxType = (patch.txType ?? cur.tx_type) as Transaction['txType'];
      const normalized = normalizeTaxFlagForType(
        nextTxType,
        patch.taxFlag,
        patch.isTaxDeductible,
        Number(cur.amount_cents),
      );
      const nextConfidence = patch.confidenceLevel ?? 'high';
      const nextReview = patch.reviewStatus ?? 'verified';
      const nextReason =
        patch.confidenceReason !== undefined
          ? patch.confidenceReason
          : `Verified manually by ${actorLabel}`;
      await this.pgPool.query(
        `UPDATE transactions
         SET category = $1, tax_flag = $2, is_tax_deductible = $3, tx_type = $4, account_id = $5, project_id = $6, match_reason = $7, confidence_level = $8, review_status = $9, confidence_reason = $10
         WHERE id = $11`,
        [
          patch.category,
          normalized.taxFlag,
          normalized.isTaxDeductible,
          nextTxType,
          patch.accountId !== undefined ? patch.accountId : cur.account_id,
          patch.projectId !== undefined ? patch.projectId : cur.project_id,
          `Updated manually by ${actorLabel}`,
          nextConfidence,
          nextReview,
          nextReason,
          txId,
        ],
      );
      return;
    }
    await this.withLocalMutation((data) => {
      const tx = data.transactions.find((t) => t.id === txId);
      if (!tx) throw new Error('Transaction not found.');
      if (patch.txType) tx.txType = patch.txType;
      if (patch.accountId !== undefined) tx.accountId = patch.accountId;
      if (patch.projectId !== undefined) tx.projectId = patch.projectId;
      const normalized = normalizeTaxFlagForType(tx.txType, patch.taxFlag, patch.isTaxDeductible, tx.amountCents);
      tx.category = patch.category;
      tx.taxFlag = normalized.taxFlag;
      tx.isTaxDeductible = normalized.isTaxDeductible;
      tx.confidenceLevel = patch.confidenceLevel ?? 'high';
      tx.reviewStatus = patch.reviewStatus ?? 'verified';
      tx.confidenceReason =
        patch.confidenceReason !== undefined
          ? patch.confidenceReason
          : `Verified manually by ${actorLabel}`;
      tx.matchReason = `Updated manually by ${actorLabel}`;
    });
  }

  async deleteTransactions(txIds: string[], actorLabel: string): Promise<{ deletedCount: number }> {
    const uniqueIds = Array.from(new Set(txIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { deletedCount: 0 };
    const now = new Date().toISOString();

    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        const rowsRes = await client.query<{
          id: string;
          account_id: string | null;
          project_id: string | null;
          amount_cents: string;
          tx_type: string;
          vendor_name: string;
        }>(
          `SELECT id, account_id, project_id, amount_cents, tx_type, vendor_name FROM transactions WHERE id = ANY($1::uuid[])`,
          [uniqueIds],
        );
        if (rowsRes.rows.length === 0) {
          await client.query('ROLLBACK');
          return { deletedCount: 0 };
        }

        await client.query(
          `UPDATE transactions SET transfer_pair_id = NULL, status = 'Approved' WHERE transfer_pair_id = ANY($1::uuid[])`,
          [uniqueIds],
        );

        for (const row of rowsRes.rows) {
          const amt = Number(row.amount_cents);
          if (row.account_id) {
            await client.query(
              `UPDATE financial_accounts SET balance_cents = balance_cents - $1, updated_at = NOW() WHERE id = $2`,
              [amt, row.account_id],
            );
          }
          if (row.project_id && row.tx_type === 'Expense') {
            await client.query(
              `UPDATE projects SET spent_cents = GREATEST(0, spent_cents - $1), updated_at = NOW() WHERE id = $2`,
              [Math.abs(amt), row.project_id],
            );
          }
        }

        await client.query(`DELETE FROM transactions WHERE id = ANY($1::uuid[])`, [uniqueIds]);
        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [
            actorLabel,
            'bank.transactions_deleted',
            'transaction',
            uniqueIds[0],
            rowsRes.rows.length === 1
              ? `Deleted transaction ${rowsRes.rows[0].vendor_name}`
              : `Deleted ${rowsRes.rows.length} ledger transactions`,
          ],
        );
        await client.query('COMMIT');
        return { deletedCount: rowsRes.rows.length };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return this.withLocalMutation((data) => {
      const idSet = new Set(uniqueIds);
      const targets = data.transactions.filter((t) => idSet.has(t.id));
      if (targets.length === 0) return { deletedCount: 0 };

      for (const tx of data.transactions) {
        if (tx.transferPairId && idSet.has(tx.transferPairId)) {
          tx.transferPairId = null;
          tx.status = 'Approved';
        }
      }

      for (const t of targets) {
        if (t.accountId) {
          const acc = data.accounts.find((a) => a.id === t.accountId);
          if (acc) {
            acc.balanceCents -= t.amountCents;
            acc.updatedAt = now;
          }
        }
        if (t.projectId && t.txType === 'Expense') {
          const proj = data.projects.find((p) => p.id === t.projectId);
          if (proj) proj.spentCents = Math.max(0, proj.spentCents - Math.abs(t.amountCents));
        }
      }

      data.transactions = data.transactions.filter((t) => !idSet.has(t.id));
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.transactions_deleted',
        entityType: 'transaction',
        entityId: uniqueIds[0],
        summary:
          targets.length === 1
            ? `Deleted transaction ${targets[0].vendorName}`
            : `Deleted ${targets.length} ledger transactions`,
        createdAt: now,
      });
      return { deletedCount: targets.length };
    });
  }

  async deleteBankImportBatch(importId: string, actorLabel: string): Promise<{ deletedCount: number }> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        const batchRes = await client.query<{ file_name: string }>('SELECT file_name FROM bank_imports WHERE id = $1', [importId]);
        if (batchRes.rows.length === 0) throw new Error('Import batch not found.');

        const rowsRes = await client.query<{
          id: string;
          account_id: string | null;
          project_id: string | null;
          amount_cents: string;
          tx_type: string;
        }>('SELECT id, account_id, project_id, amount_cents, tx_type FROM transactions WHERE import_id = $1', [importId]);

        const txIds = rowsRes.rows.map((r) => r.id);
        if (txIds.length > 0) {
          await client.query(
            `UPDATE transactions SET transfer_pair_id = NULL, status = 'Approved' WHERE transfer_pair_id = ANY($1::uuid[])`,
            [txIds],
          );
          for (const row of rowsRes.rows) {
            const amt = Number(row.amount_cents);
            if (row.account_id) {
              await client.query(
                `UPDATE financial_accounts SET balance_cents = balance_cents - $1, updated_at = NOW() WHERE id = $2`,
                [amt, row.account_id],
              );
            }
            if (row.project_id && row.tx_type === 'Expense') {
              await client.query(
                `UPDATE projects SET spent_cents = GREATEST(0, spent_cents - $1), updated_at = NOW() WHERE id = $2`,
                [Math.abs(amt), row.project_id],
              );
            }
          }
          await client.query('DELETE FROM transactions WHERE import_id = $1', [importId]);
        }

        await client.query('DELETE FROM bank_imports WHERE id = $1', [importId]);
        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [actorLabel, 'bank.batch_deleted', 'bank_import', importId, `Deleted import batch ${batchRes.rows[0].file_name} (${txIds.length} rows)`],
        );
        await client.query('COMMIT');
        return { deletedCount: txIds.length };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return this.withLocalMutation((data) => {
      const batch = data.bankImports.find((b) => b.id === importId);
      if (!batch) throw new Error('Import batch not found.');
      const targets = data.transactions.filter((t) => t.importId === importId);
      const idSet = new Set(targets.map((t) => t.id));

      for (const tx of data.transactions) {
        if (tx.transferPairId && idSet.has(tx.transferPairId)) {
          tx.transferPairId = null;
          tx.status = 'Approved';
        }
      }

      for (const t of targets) {
        if (t.accountId) {
          const acc = data.accounts.find((a) => a.id === t.accountId);
          if (acc) {
            acc.balanceCents -= t.amountCents;
            acc.updatedAt = now;
          }
        }
        if (t.projectId && t.txType === 'Expense') {
          const proj = data.projects.find((p) => p.id === t.projectId);
          if (proj) proj.spentCents = Math.max(0, proj.spentCents - Math.abs(t.amountCents));
        }
      }

      data.transactions = data.transactions.filter((t) => t.importId !== importId);
      data.bankImports = data.bankImports.filter((b) => b.id !== importId);
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.batch_deleted',
        entityType: 'bank_import',
        entityId: importId,
        summary: `Deleted import batch ${batch.fileName} (${targets.length} rows)`,
        createdAt: now,
      });
      return { deletedCount: targets.length };
    });
  }

  async resetLedgerTransactions(
    options: { resetAccountBalances: boolean; clearRules: boolean },
    actorLabel: string,
  ): Promise<{ deletedCount: number }> {
    const now = new Date().toISOString();
    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        const rowsRes = await client.query<{
          account_id: string | null;
          project_id: string | null;
          amount_cents: string;
          tx_type: string;
        }>('SELECT account_id, project_id, amount_cents, tx_type FROM transactions');

        for (const row of rowsRes.rows) {
          const amt = Number(row.amount_cents);
          if (!options.resetAccountBalances && row.account_id) {
            await client.query(
              `UPDATE financial_accounts SET balance_cents = balance_cents - $1, updated_at = NOW() WHERE id = $2`,
              [amt, row.account_id],
            );
          }
          if (row.project_id && row.tx_type === 'Expense') {
            await client.query(
              `UPDATE projects SET spent_cents = GREATEST(0, spent_cents - $1), updated_at = NOW() WHERE id = $2`,
              [Math.abs(amt), row.project_id],
            );
          }
        }

        if (options.resetAccountBalances) {
          await client.query('UPDATE financial_accounts SET balance_cents = 0, updated_at = NOW()');
        }

        await client.query('DELETE FROM transactions');
        await client.query('DELETE FROM bank_imports');
        if (options.clearRules) {
          await client.query('DELETE FROM categorization_rules');
        }
        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [
            actorLabel,
            'bank.ledger_reset',
            'transaction',
            'all',
            `Cleared ${rowsRes.rows.length} ledger transactions${options.resetAccountBalances ? ' and zeroed account balances' : ''}`,
          ],
        );
        await client.query('COMMIT');
        return { deletedCount: rowsRes.rows.length };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return this.withLocalMutation((data) => {
      const deletedCount = data.transactions.length;
      for (const t of data.transactions) {
        if (!options.resetAccountBalances && t.accountId) {
          const acc = data.accounts.find((a) => a.id === t.accountId);
          if (acc) {
            acc.balanceCents -= t.amountCents;
            acc.updatedAt = now;
          }
        }
        if (t.projectId && t.txType === 'Expense') {
          const proj = data.projects.find((p) => p.id === t.projectId);
          if (proj) proj.spentCents = Math.max(0, proj.spentCents - Math.abs(t.amountCents));
        }
      }
      if (options.resetAccountBalances) {
        for (const acc of data.accounts) {
          acc.balanceCents = 0;
          acc.updatedAt = now;
        }
      }
      data.transactions = [];
      data.bankImports = [];
      if (options.clearRules) {
        data.rules = [];
      }
      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel,
        action: 'bank.ledger_reset',
        entityType: 'transaction',
        entityId: 'all',
        summary: `Cleared ${deletedCount} ledger transactions${options.resetAccountBalances ? ' and zeroed account balances' : ''}`,
        createdAt: now,
      });
      return { deletedCount };
    });
  }
}
