import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { buildPgConfig, runPostgresMigrations } from './migrate.ts';
import { createDefaultSeedData } from './seedData.ts';
import { hashPassword, hashSessionToken } from './auth.ts';
import {
  getLogoMimeTypeFromKey,
  normalizeWorkspaceBranding,
  validateLogoDataUrl,
  verifyRasterMagicBytes,
} from '../lib/branding.ts';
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

export class ChartroomStore {
  private pgPool: Pool | null = null;
  private backend: 'postgresql' | 'local-embedded' = 'local-embedded';
  private dataDir: string;
  private documentDir: string;
  private storeFilePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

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
      await runPostgresMigrations(this.pgPool);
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
      version: '1.0.0',
      apiVersion: 'v1',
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
      transactions: parsed.transactions ?? [],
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
          `INSERT INTO financial_accounts (id, name, account_type, institution, balance_cents, updated_at) VALUES ($1, $2, $3, $4, $5, $6)`,
          [mapUuid(a.id), a.name, a.accountType, a.institution, a.balanceCents, a.updatedAt],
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
          `INSERT INTO categorization_rules (id, vendor_pattern, normalized_vendor, category, tx_type, is_tax_deductible, tax_flag, confidence_hits, explanation, is_active, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [mapUuid(r.id), r.vendorPattern, r.normalizedVendor, r.category, r.txType, r.isTaxDeductible, r.taxFlag, r.confidenceHits, r.explanation, r.isActive, r.createdAt],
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
          `INSERT INTO bank_imports (id, file_name, source_account, row_count, auto_categorized_count, imported_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [mapUuid(bi.id), bi.fileName, bi.sourceAccount, bi.rowCount, bi.autoCategorizedCount, bi.importedBy, bi.createdAt],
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
        this.pgPool.query('SELECT * FROM categorization_rules ORDER BY confidence_hits DESC'),
        this.pgPool.query('SELECT * FROM bank_imports ORDER BY created_at DESC'),
        this.pgPool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40'),
        this.pgPool.query('SELECT id, email, full_name, role, is_active, created_at FROM users ORDER BY created_at ASC'),
      ]);

      const revsByDoc = new Map<string, DocumentRevision[]>();
      for (const r of revsRes.rows) {
        const rev: DocumentRevision = {
          id: r.id,
          documentId: r.document_id,
          revisionCode: r.revision_code,
          releaseState: r.release_state,
          fileName: r.file_name,
          mimeType: r.mime_type,
          fileSizeBytes: Number(r.file_size_bytes),
          sha256Checksum: r.sha256_checksum,
          storageKey: r.storage_key,
          previewUrl: r.storage_key.startsWith('/src/') ? r.storage_key : `/api/v1/documents/files/${encodeURIComponent(r.storage_key)}`,
          changeNote: r.change_note,
          approvedBy: r.approved_by,
          approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
          uploadedBy: r.uploaded_by,
          createdAt: new Date(r.created_at).toISOString(),
        };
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
        projects: projectsRes.rows.map((p) => ({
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
        })),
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
        documents: docsRes.rows.map((d) => ({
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
          revisions: revsByDoc.get(d.id) ?? [],
          createdAt: new Date(d.created_at).toISOString(),
          updatedAt: new Date(d.updated_at).toISOString(),
        })),
        accounts: accountsRes.rows.map((a) => ({
          id: a.id,
          name: a.name,
          accountType: a.account_type,
          institution: a.institution,
          balanceCents: Number(a.balance_cents),
          updatedAt: new Date(a.updated_at).toISOString(),
        })),
        invoices: invoicesRes.rows.map((inv) => ({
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
        })),
        bills: billsRes.rows.map((b) => ({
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
        })),
        transactions: txRes.rows.map((tx) => ({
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
          status: tx.status,
          dedupeHash: tx.dedupe_hash,
          createdAt: new Date(tx.created_at).toISOString(),
        })),
        rules: rulesRes.rows.map((r) => ({
          id: r.id,
          vendorPattern: r.vendor_pattern,
          normalizedVendor: r.normalized_vendor,
          category: r.category,
          txType: r.tx_type,
          isTaxDeductible: r.is_tax_deductible,
          taxFlag: r.tax_flag,
          confidenceHits: r.confidence_hits,
          explanation: r.explanation,
          isActive: r.is_active,
          createdAt: new Date(r.created_at).toISOString(),
        })),
        bankImports: importsRes.rows.map((bi) => ({
          id: bi.id,
          fileName: bi.file_name,
          sourceAccount: bi.source_account,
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
    const quoteNumber = `Q-2026-${Math.floor(100 + Math.random() * 899)}`;
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO quotes (id, quote_number, company_id, project_id, title, amount_cents, status, valid_until, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, quoteNumber, input.companyId, input.projectId ?? null, input.title, input.amountCents, input.status, input.validUntil || null, input.notes, createdAt],
      );
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'crm.quote_created', 'quote', id, `Created quote ${quoteNumber}: ${input.title}`],
      );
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
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [input.uploadedBy, 'document.revision_added', 'document', input.documentId, `Created ${doc.doc_number} Rev ${nextRev}`],
      );
      const snapshot = await this.getWorkspaceSnapshot();
      return snapshot.documents.find((d) => d.id === input.documentId)!;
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
      await this.pgPool.query(
        `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
        [actorLabel, 'document.state_changed', 'document', documentId, `${doc.doc_number} Rev ${doc.current_revision} marked ${releaseState}`],
      );
      const snapshot = await this.getWorkspaceSnapshot();
      return snapshot.documents.find((d) => d.id === documentId)!;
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
      projectId: string | null;
      dedupeHash: string;
      learnRule: boolean;
    }>;
    importedBy: string;
  }): Promise<{ importedCount: number; rulesLearnedCount: number }> {
    const now = new Date().toISOString();
    const importId = crypto.randomUUID();
    let rulesLearnedCount = 0;

    if (this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        const autoCount = input.rows.filter((r) => r.matchedRuleId !== null).length;
        await client.query(
          `INSERT INTO bank_imports (id, file_name, source_account, row_count, auto_categorized_count, imported_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [importId, input.fileName, input.sourceAccount, input.rows.length, autoCount, input.importedBy, now],
        );

        for (const r of input.rows) {
          let ruleId = r.matchedRuleId;
          if (r.learnRule && r.vendorName.trim().length > 1) {
            const upsertRes = await client.query<{ id: string }>(
              `INSERT INTO categorization_rules (vendor_pattern, normalized_vendor, category, tx_type, is_tax_deductible, tax_flag, confidence_hits, explanation)
               VALUES ($1, $2, $3, $4, $5, $6, 1, $7)
               ON CONFLICT (vendor_pattern) DO UPDATE SET
                 category = EXCLUDED.category,
                 tx_type = EXCLUDED.tx_type,
                 is_tax_deductible = EXCLUDED.is_tax_deductible,
                 tax_flag = EXCLUDED.tax_flag,
                 confidence_hits = categorization_rules.confidence_hits + 1,
                 updated_at = NOW()
               RETURNING id`,
              [r.vendorName, r.vendorName, r.category, r.txType, r.isTaxDeductible, r.taxFlag, `Learned from ${input.fileName}`],
            );
            ruleId = upsertRes.rows[0]?.id ?? ruleId;
            rulesLearnedCount += 1;
          }

          await client.query(
            `INSERT INTO transactions (import_id, account_id, project_id, tx_date, raw_description, vendor_name, amount_cents, tx_type, category, is_tax_deductible, tax_flag, is_recurring, match_reason, rule_id, status, dedupe_hash, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'Approved', $15, $16)
             ON CONFLICT (dedupe_hash) DO NOTHING`,
            [importId, input.accountId, r.projectId, r.txDate, r.rawDescription, r.vendorName, r.amountCents, r.txType, r.category, r.isTaxDeductible, r.taxFlag, r.isRecurring, r.matchReason, ruleId, r.dedupeHash, now],
          );

          if (r.projectId && r.txType === 'Expense') {
            await client.query(
              `UPDATE projects SET spent_cents = spent_cents + $1, updated_at = NOW() WHERE id = $2`,
              [Math.abs(r.amountCents), r.projectId],
            );
          }
        }

        await client.query(
          `INSERT INTO audit_logs (actor_label, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, $4, $5)`,
          [input.importedBy, 'bank.import_committed', 'bank_import', importId, `Imported ${input.rows.length} transactions from ${input.fileName}`],
        );
        await client.query('COMMIT');
        return { importedCount: input.rows.length, rulesLearnedCount };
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

      for (const r of input.rows) {
        if (existingHashes.has(r.dedupeHash)) continue;
        let ruleId = r.matchedRuleId;

        if (r.learnRule && r.vendorName.trim().length > 1) {
          const existingRule = data.rules.find(
            (rule) => rule.vendorPattern.toLowerCase() === r.vendorName.toLowerCase(),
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
              normalizedVendor: r.vendorName,
              category: r.category,
              txType: r.txType,
              isTaxDeductible: r.isTaxDeductible,
              taxFlag: r.taxFlag,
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

        const tx: Transaction = {
          id: crypto.randomUUID(),
          importId,
          accountId: input.accountId,
          projectId: r.projectId,
          companyId: null,
          txDate: r.txDate,
          rawDescription: r.rawDescription,
          vendorName: r.vendorName,
          amountCents: r.amountCents,
          txType: r.txType,
          category: r.category,
          isTaxDeductible: r.isTaxDeductible,
          taxFlag: r.taxFlag,
          isRecurring: r.isRecurring,
          matchReason: r.matchReason,
          ruleId,
          status: 'Approved',
          dedupeHash: r.dedupeHash,
          createdAt: now,
        };
        data.transactions.unshift(tx);
        existingHashes.add(r.dedupeHash);
        importedCount += 1;

        if (r.projectId && r.txType === 'Expense') {
          const proj = data.projects.find((p) => p.id === r.projectId);
          if (proj) proj.spentCents += Math.abs(r.amountCents);
        }
      }

      data.bankImports.unshift({
        id: importId,
        fileName: input.fileName,
        sourceAccount: input.sourceAccount,
        rowCount: importedCount,
        autoCategorizedCount: input.rows.filter((r) => r.matchedRuleId !== null).length,
        importedBy: input.importedBy,
        createdAt: now,
      });

      data.auditLogs.unshift({
        id: crypto.randomUUID(),
        actorLabel: input.importedBy,
        action: 'bank.import_committed',
        entityType: 'bank_import',
        entityId: importId,
        summary: `Imported ${importedCount} transactions from ${input.fileName} (${rulesLearnedCount} rules updated)`,
        createdAt: now,
      });

      return { importedCount, rulesLearnedCount };
    });
  }

  async toggleRuleActive(ruleId: string, isActive: boolean): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.query('UPDATE categorization_rules SET is_active = $1, updated_at = NOW() WHERE id = $2', [isActive, ruleId]);
      return;
    }
    await this.withLocalMutation((data) => {
      const rule = data.rules.find((r) => r.id === ruleId);
      if (rule) rule.isActive = isActive;
    });
  }

  async updateTransactionCategory(
    txId: string,
    patch: { category: string; taxFlag: Transaction['taxFlag']; isTaxDeductible: boolean },
    actorLabel: string,
  ): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.query(
        'UPDATE transactions SET category = $1, tax_flag = $2, is_tax_deductible = $3 WHERE id = $4',
        [patch.category, patch.taxFlag, patch.isTaxDeductible, txId],
      );
      return;
    }
    await this.withLocalMutation((data) => {
      const tx = data.transactions.find((t) => t.id === txId);
      if (tx) {
        tx.category = patch.category;
        tx.taxFlag = patch.taxFlag;
        tx.isTaxDeductible = patch.isTaxDeductible;
        tx.matchReason = `Updated manually by ${actorLabel}`;
      }
    });
  }
}
