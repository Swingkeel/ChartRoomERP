import path from 'node:path';
import fs from 'node:fs';
import express, { type NextFunction, type Response } from 'express';
import dotenv from 'dotenv';
import * as XLSX from 'xlsx';
import {
  generateSessionToken,
  requireRoles,
  type AuthenticatedRequest,
} from './src/server/auth.ts';
import { ChartroomStore } from './src/server/store.ts';
import {
  detectLikelyInvertedCreditCardSigns,
  normalizeDateString,
  parseBankCsv,
  parseMoneyToCents,
  parseOfxOrQfx,
  previewBankTransactions,
  type RawBankRow,
} from './src/lib/bankEngine.ts';
import { computeFinancialStatements } from './src/lib/financialEngine.ts';
import type { FinancialAccount, Project, ProjectMilestone, ReleaseState, UserRole } from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const store = new ChartroomStore();
  await store.init();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '50mb' }));

  // ---------------------------------------------------------------------------
  // Public Health & API Discovery Routes
  // ---------------------------------------------------------------------------
  app.get('/api/health', async (_req, res) => {
    try {
      const authStatus = await store.getAuthStatus();
      res.json({
        status: 'ok',
        service: 'chartroom-erp',
        runtime: store.getRuntimeInfo(),
        initialized: authStatus.initialized,
        companyName: authStatus.workspaceSettings.companyName,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(500).json({ status: 'error' });
    }
  });

  app.get('/api/v1/schema', (_req, res) => {
    res.json({
      name: 'ChartroomERP Business Operating System API',
      version: '1.0.0',
      architecture: {
        backbone: 'projects',
        auth: 'Bearer session token (scrypt + HMAC-SHA256)',
        futureIntegrations: [
          'GraphQL endpoint (/graphql planned in v1.2)',
          'AI Agent tool bindings (read/draft quotes/forecasts)',
          'Ocean telemetry, vessel tracking & lighting simulation plugins',
        ],
      },
      endpoints: [
        'GET /api/v1/workspace',
        'POST /api/v1/crm/companies',
        'POST /api/v1/crm/contacts',
        'POST /api/v1/crm/interactions',
        'POST /api/v1/crm/quotes',
        'POST /api/v1/projects',
        'PATCH /api/v1/projects/:id/status',
        'POST /api/v1/projects/:id/milestones',
        'POST /api/v1/projects/:id/items',
        'POST /api/v1/documents',
        'POST /api/v1/documents/:id/revisions',
        'PATCH /api/v1/documents/:id/release-state',
        'POST /api/v1/bank-import/parse',
        'POST /api/v1/bank-import/commit',
        'GET /api/v1/financials/summary',
      ],
    });
  });

  // ---------------------------------------------------------------------------
  // Authentication & First-Run Bootstrap Routes
  // ---------------------------------------------------------------------------
  app.get('/api/v1/auth/status', async (_req, res) => {
    try {
      const status = await store.getAuthStatus();
      res.json(status);
    } catch (error) {
      console.error('Auth status failed:', error);
      res.status(500).json({ error: 'Unable to check workspace status.' });
    }
  });

  app.post('/api/v1/auth/bootstrap', async (req, res) => {
    try {
      const { fullName, email, password, includeSampleData, companyName, companyTagline, logoDataUrl } = req.body ?? {};
      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (typeof email !== 'string' || !email.includes('@')) {
        res.status(400).json({ error: 'A valid email address is required.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const user = await store.bootstrapFounder({
        fullName,
        email,
        password,
        includeSampleData: includeSampleData !== false,
        companyName: typeof companyName === 'string' ? companyName : undefined,
        companyTagline: typeof companyTagline === 'string' ? companyTagline : undefined,
        logoDataUrl: typeof logoDataUrl === 'string' ? logoDataUrl : null,
      });

      const { rawToken, tokenHash } = generateSessionToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await store.createSession(user.id, tokenHash, expiresAt);

      res.status(201).json({ token: rawToken, user });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Initialization failed.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/v1/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const user = await store.authenticateUser(email, password);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const { rawToken, tokenHash } = generateSessionToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await store.createSession(user.id, tokenHash, expiresAt);
      res.json({ token: rawToken, user });
    } catch (error) {
      console.error('Login failed:', error);
      res.status(500).json({ error: 'Sign-in failed.' });
    }
  });

  // Bearer token middleware for all protected /api/v1 routes
  const authenticateRequest = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication token is empty.' });
      return;
    }
    try {
      const user = await store.getUserBySessionToken(rawToken);
      if (!user) {
        res.status(401).json({ error: 'Session expired or invalid.' });
        return;
      }
      req.authUser = { ...user, authMethod: 'session' };
      next();
    } catch (error) {
      console.error('Session verification error:', error);
      res.status(500).json({ error: 'Unable to verify session.' });
    }
  };

  app.post('/api/v1/auth/logout', authenticateRequest, async (req: AuthenticatedRequest, res) => {
    const rawToken = req.headers.authorization?.slice('Bearer '.length).trim();
    if (rawToken) {
      await store.revokeSession(rawToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/v1/auth/me', authenticateRequest, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/v1/users', authenticateRequest, requireRoles(['admin']), async (req: AuthenticatedRequest, res) => {
    try {
      const { email, fullName, role, password } = req.body ?? {};
      const validRoles: UserRole[] = ['admin', 'engineer', 'finance', 'viewer'];
      if (typeof email !== 'string' || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email is required.' });
        return;
      }
      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (!validRoles.includes(role)) {
        res.status(400).json({ error: 'Invalid role.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      const created = await store.createUser({ email, fullName, role, password });
      res.status(201).json({ user: created });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to create user.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Workspace Branding & Snapshot
  // ---------------------------------------------------------------------------
  app.get('/api/v1/workspace/logo/:storageKey', async (req, res) => {
    try {
      const logo = await store.readWorkspaceLogo(String(req.params.storageKey));
      if (!logo) {
        res.status(404).json({ error: 'Workspace logo not found.' });
        return;
      }
      res.setHeader('Content-Type', logo.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(logo.buffer);
    } catch {
      res.status(400).json({ error: 'Invalid logo storage key.' });
    }
  });

  app.patch('/api/v1/workspace/settings', authenticateRequest, requireRoles(['admin']), async (req: AuthenticatedRequest, res) => {
    try {
      const { companyName, companyTagline, logoDataUrl, clearLogo } = req.body ?? {};
      if (typeof companyName !== 'string' || companyName.trim().length < 2) {
        res.status(400).json({ error: 'Company name must be at least 2 characters.' });
        return;
      }
      const workspaceSettings = await store.updateWorkspaceSettings(
        {
          companyName,
          companyTagline: typeof companyTagline === 'string' ? companyTagline : '',
          logoDataUrl: typeof logoDataUrl === 'string' ? logoDataUrl : null,
          clearLogo: Boolean(clearLogo),
        },
        req.authUser!.fullName,
      );
      res.json({ workspaceSettings });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to update workspace settings.' });
    }
  });

  app.get('/api/v1/workspace', authenticateRequest, async (_req: AuthenticatedRequest, res) => {
    try {
      const snapshot = await store.getWorkspaceSnapshot();
      res.json(snapshot);
    } catch (error) {
      console.error('Failed to load workspace:', error);
      res.status(500).json({ error: 'Unable to load workspace data.' });
    }
  });

  // ---------------------------------------------------------------------------
  // CRM Routes
  // ---------------------------------------------------------------------------
  app.post('/api/v1/crm/companies', authenticateRequest, requireRoles(['admin', 'engineer', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { name, industry, website, pipelineStage, annualValueCents, billingAddress, notes } = req.body ?? {};
      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Company name is required.' });
        return;
      }
      const company = await store.createCompany(
        {
          name: name.trim(),
          industry: String(industry || ''),
          website: String(website || ''),
          pipelineStage: pipelineStage || 'Lead',
          annualValueCents: Number(annualValueCents || 0),
          billingAddress: String(billingAddress || ''),
          notes: String(notes || ''),
        },
        req.authUser!.fullName,
      );
      res.status(201).json({ company });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create company.' });
    }
  });

  app.post('/api/v1/crm/contacts', authenticateRequest, requireRoles(['admin', 'engineer', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId, fullName, title, email, phone, isPrimary } = req.body ?? {};
      if (!companyId || typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Company and contact name are required.' });
        return;
      }
      const contact = await store.createContact({
        companyId,
        fullName: fullName.trim(),
        title: String(title || ''),
        email: String(email || ''),
        phone: String(phone || ''),
        isPrimary: Boolean(isPrimary),
      });
      res.status(201).json({ contact });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create contact.' });
    }
  });

  app.post('/api/v1/crm/interactions', authenticateRequest, requireRoles(['admin', 'engineer', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId, contactId, projectId, channel, subject, body } = req.body ?? {};
      if (!companyId || typeof subject !== 'string' || subject.trim().length < 2) {
        res.status(400).json({ error: 'Company and subject are required.' });
        return;
      }
      const interaction = await store.createInteraction(
        {
          companyId,
          contactId: contactId || null,
          projectId: projectId || null,
          channel: channel || 'Note',
          subject: subject.trim(),
          body: String(body || ''),
          createdBy: req.authUser!.fullName,
        },
        req.authUser!.fullName,
      );
      res.status(201).json({ interaction });
    } catch (error) {
      res.status(500).json({ error: 'Failed to log interaction.' });
    }
  });

  app.post('/api/v1/crm/quotes', authenticateRequest, requireRoles(['admin', 'engineer', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId, projectId, title, amountCents, status, validUntil, notes } = req.body ?? {};
      if (!companyId || typeof title !== 'string' || title.trim().length < 2) {
        res.status(400).json({ error: 'Company and quote title are required.' });
        return;
      }
      const quote = await store.createQuote(
        {
          companyId,
          projectId: projectId || null,
          title: title.trim(),
          amountCents: Math.max(0, Number(amountCents || 0)),
          status: status || 'Draft',
          validUntil: String(validUntil || ''),
          notes: String(notes || ''),
        },
        req.authUser!.fullName,
      );
      res.status(201).json({ quote });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create quote.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Project Routes
  // ---------------------------------------------------------------------------
  app.post('/api/v1/projects', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { name, category, status, companyId, budgetCents, deadline, leadEngineer, summary, notes } = req.body ?? {};
      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Project name is required.' });
        return;
      }
      const project = await store.createProject(
        {
          name: name.trim(),
          category: category || 'Subsea Product',
          status: status || 'Active',
          companyId: companyId || null,
          budgetCents: Math.max(0, Number(budgetCents || 0)),
          deadline: String(deadline || ''),
          leadEngineer: String(leadEngineer || req.authUser!.fullName),
          summary: String(summary || ''),
          notes: String(notes || ''),
        },
        req.authUser!.fullName,
      );
      res.status(201).json({ project });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create project.' });
    }
  });

  app.patch('/api/v1/projects/:id/status', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { status } = req.body ?? {};
      const allowed: Project['status'][] = ['Planning', 'Active', 'In Review', 'Blocked', 'Completed', 'On Hold'];
      if (!allowed.includes(status)) {
        res.status(400).json({ error: 'Invalid project status.' });
        return;
      }
      const project = await store.updateProjectStatus(String(req.params.id), status, req.authUser!.fullName);
      res.json({ project });
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Project not found.' });
    }
  });

  app.post('/api/v1/projects/:id/milestones', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { title, dueDate, status, owner } = req.body ?? {};
      if (typeof title !== 'string' || title.trim().length < 2) {
        res.status(400).json({ error: 'Milestone title is required.' });
        return;
      }
      const milestone = await store.createMilestone({
        projectId: String(req.params.id),
        title: title.trim(),
        dueDate: String(dueDate || ''),
        status: status || 'Pending',
        owner: String(owner || req.authUser!.fullName),
      });
      res.status(201).json({ milestone });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create milestone.' });
    }
  });

  app.patch('/api/v1/milestones/:id', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { status } = req.body ?? {};
      const allowed: ProjectMilestone['status'][] = ['Pending', 'In Progress', 'Completed', 'At Risk'];
      if (!allowed.includes(status)) {
        res.status(400).json({ error: 'Invalid milestone status.' });
        return;
      }
      const milestone = await store.toggleMilestoneStatus(String(req.params.id), status);
      res.json({ milestone });
    } catch (error) {
      res.status(404).json({ error: 'Milestone not found.' });
    }
  });

  app.post('/api/v1/projects/:id/items', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { itemType, title, description, status, severity, dueDate } = req.body ?? {};
      if (typeof title !== 'string' || title.trim().length < 2) {
        res.status(400).json({ error: 'Item title is required.' });
        return;
      }
      const item = await store.createProjectItem({
        projectId: String(req.params.id),
        itemType: itemType || 'Deliverable',
        title: title.trim(),
        description: String(description || ''),
        status: status || 'Open',
        severity,
        dueDate: dueDate || undefined,
      });
      res.status(201).json({ item });
    } catch (error) {
      res.status(500).json({ error: 'Failed to add project item.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Engineering Document Control Routes
  // ---------------------------------------------------------------------------
  app.post('/api/v1/documents', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { docNumber, title, docType, projectId, companyId, tags, description, fileName, mimeType, fileBase64, changeNote } = req.body ?? {};
      if (typeof title !== 'string' || title.trim().length < 2) {
        res.status(400).json({ error: 'Document title is required.' });
        return;
      }
      const generatedDocNum =
        typeof docNumber === 'string' && docNumber.trim().length > 0
          ? docNumber.trim().toUpperCase()
          : `DOC-${Math.floor(1000 + Math.random() * 8999)}`;

      const document = await store.createDocument({
        docNumber: generatedDocNum,
        title: title.trim(),
        docType: docType || 'Drawing',
        projectId: projectId || null,
        companyId: companyId || null,
        tags: Array.isArray(tags) ? tags : [],
        description: String(description || ''),
        fileName: String(fileName || `${generatedDocNum}_RevA.pdf`),
        mimeType: String(mimeType || 'application/pdf'),
        fileBase64: typeof fileBase64 === 'string' ? fileBase64 : undefined,
        changeNote: String(changeNote || 'Initial release'),
        uploadedBy: req.authUser!.fullName,
      });
      res.status(201).json({ document });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create document.' });
    }
  });

  app.post('/api/v1/documents/:id/revisions', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { fileName, mimeType, fileBase64, changeNote } = req.body ?? {};
      const document = await store.addDocumentRevision({
        documentId: String(req.params.id),
        fileName: String(fileName || 'revision_upload.pdf'),
        mimeType: String(mimeType || 'application/octet-stream'),
        fileBase64: typeof fileBase64 === 'string' ? fileBase64 : undefined,
        changeNote: String(changeNote || 'Updated revision'),
        uploadedBy: req.authUser!.fullName,
      });
      res.status(201).json({ document });
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Document not found.' });
    }
  });

  app.patch('/api/v1/documents/:id/release-state', authenticateRequest, requireRoles(['admin', 'engineer']), async (req: AuthenticatedRequest, res) => {
    try {
      const { releaseState } = req.body ?? {};
      const allowed: ReleaseState[] = ['Draft', 'In Review', 'Released', 'Obsolete'];
      if (!allowed.includes(releaseState)) {
        res.status(400).json({ error: 'Invalid release state.' });
        return;
      }
      const document = await store.updateDocumentReleaseState(String(req.params.id), releaseState, req.authUser!.fullName);
      res.json({ document });
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Document not found.' });
    }
  });

  app.get('/api/v1/documents/files/:storageKey', authenticateRequest, async (req: AuthenticatedRequest, res) => {
    try {
      const storageKey = String(req.params.storageKey);
      const blob = await store.readDocumentBlob(storageKey);
      if (!blob) {
        res.status(404).json({ error: 'File not found in document storage.' });
        return;
      }
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(storageKey)}"`);
      res.send(blob);
    } catch {
      res.status(400).json({ error: 'Invalid storage key.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Financial Accounts Routes
  // ---------------------------------------------------------------------------
  app.post('/api/v1/accounts', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { name, accountType, institution, last4, balanceCents } = req.body ?? {};
      const validTypes: FinancialAccount['accountType'][] = ['Checking', 'Savings', 'Credit Card', 'Asset', 'Liability'];
      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Account name is required.' });
        return;
      }
      if (!validTypes.includes(accountType)) {
        res.status(400).json({ error: 'Invalid account type.' });
        return;
      }
      const account = await store.createFinancialAccount(
        {
          name: name.trim(),
          accountType,
          institution: String(institution || '').trim(),
          last4: typeof last4 === 'string' ? last4 : '',
          balanceCents: Number(balanceCents || 0),
        },
        req.authUser!.fullName,
      );
      res.status(201).json({ account });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create account.' });
    }
  });

  app.patch('/api/v1/accounts/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { name, accountType, institution, last4, balanceCents } = req.body ?? {};
      const validTypes: FinancialAccount['accountType'][] = ['Checking', 'Savings', 'Credit Card', 'Asset', 'Liability'];
      if (typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: 'Account name is required.' });
        return;
      }
      if (!validTypes.includes(accountType)) {
        res.status(400).json({ error: 'Invalid account type.' });
        return;
      }
      const account = await store.updateFinancialAccount(
        String(req.params.id),
        {
          name: name.trim(),
          accountType,
          institution: String(institution || '').trim(),
          last4: typeof last4 === 'string' ? last4 : '',
          balanceCents: Number(balanceCents || 0),
        },
        req.authUser!.fullName,
      );
      res.json({ account });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update account.' });
    }
  });

  app.delete('/api/v1/accounts/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      await store.deleteFinancialAccount(String(req.params.id), req.authUser!.fullName);
      res.json({ ok: true });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to delete account.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Bank Import Automation & Financials
  // ---------------------------------------------------------------------------
  app.post('/api/v1/bank-import/parse', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { fileName, csvText, fileBase64, accountId, invertSigns } = req.body ?? {};
      const snapshot = await store.getWorkspaceSnapshot();
      let rawRows: RawBankRow[] = [];
      let accountHintLast4: string | null = null;
      let accountHintType: FinancialAccount['accountType'] | null = null;

      const ext = String(fileName || '').toLowerCase();
      if (typeof csvText === 'string' && csvText.trim().length > 0) {
        if (ext.endsWith('.ofx') || ext.endsWith('.qfx') || /<OFX>/i.test(csvText)) {
          const parsedOfx = parseOfxOrQfx(csvText);
          rawRows = parsedOfx.rows;
          accountHintLast4 = parsedOfx.accountHintLast4;
          accountHintType = parsedOfx.accountHintType;
        } else {
          rawRows = parseBankCsv(csvText);
        }
      } else if (typeof fileBase64 === 'string' && fileBase64.length > 0) {
        const cleanB64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
        const buffer = Buffer.from(cleanB64, 'base64');
        if (ext.endsWith('.xlsx') || ext.endsWith('.xls')) {
          const workbook = XLSX.read(buffer, { type: 'buffer' });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
          rawRows = sheetRows
            .map<RawBankRow | null>((r) => {
              const keys = Object.keys(r);
              const dateKey = keys.find((k) => k.toLowerCase().includes('date'));
              const descKey = keys.find((k) => ['description', 'memo', 'payee', 'merchant', 'name'].some((x) => k.toLowerCase().includes(x)));
              const txTypeKey = keys.find((k) => ['transaction', 'type', 'tx type'].includes(k.toLowerCase()));
              const amtKey = keys.find((k) => k.toLowerCase().includes('amount'));
              const debitKey = keys.find((k) => k.toLowerCase().includes('debit'));
              const creditKey = keys.find((k) => k.toLowerCase().includes('credit'));
              if (!dateKey || !descKey) return null;
              const bankTxType = txTypeKey ? String(r[txTypeKey]).trim() : null;
              let amountCents = 0;
              if (amtKey) {
                amountCents = parseMoneyToCents(String(r[amtKey]));
                if (amountCents > 0 && bankTxType && /^(debit|withdrawal|sale|fee|charge)$/i.test(bankTxType)) {
                  amountCents = -amountCents;
                }
              } else {
                const debit = debitKey ? Math.abs(parseMoneyToCents(String(r[debitKey]))) : 0;
                const credit = creditKey ? Math.abs(parseMoneyToCents(String(r[creditKey]))) : 0;
                amountCents = credit > 0 ? credit : -debit;
              }
              return {
                txDate: normalizeDateString(String(r[dateKey])),
                rawDescription: String(r[descKey]),
                amountCents,
                bankTransactionType: bankTxType,
              };
            })
            .filter((x): x is RawBankRow => x !== null && x.rawDescription.trim().length > 0);
        } else {
          const decoded = buffer.toString('utf8');
          if (ext.endsWith('.ofx') || ext.endsWith('.qfx') || /<OFX>/i.test(decoded)) {
            const parsedOfx = parseOfxOrQfx(decoded);
            rawRows = parsedOfx.rows;
            accountHintLast4 = parsedOfx.accountHintLast4;
            accountHintType = parsedOfx.accountHintType;
          } else {
            rawRows = parseBankCsv(decoded);
          }
        }
      } else {
        res.status(400).json({ error: 'Provide a CSV, Excel, OFX, or QFX bank export file.' });
        return;
      }

      // Match suggested account by OFX last4 or filename hints
      let suggestedAccountId: string | null = typeof accountId === 'string' && accountId ? accountId : null;
      if (!suggestedAccountId && accountHintLast4) {
        const byLast4 = snapshot.accounts.find((a) => a.last4 && a.last4 === accountHintLast4);
        if (byLast4) suggestedAccountId = byLast4.id;
      }
      if (!suggestedAccountId && (accountHintType || /credit|card|visa|mc|amex/i.test(ext))) {
        const desiredType = accountHintType ?? 'Credit Card';
        const byType = snapshot.accounts.find((a) => a.accountType === desiredType);
        if (byType) suggestedAccountId = byType.id;
      }

      const effectiveAccountId = (typeof accountId === 'string' && accountId) ? accountId : suggestedAccountId;
      const effectiveAccount = snapshot.accounts.find((a) => a.id === effectiveAccountId);
      const suggestedInvertSigns = detectLikelyInvertedCreditCardSigns(rawRows, effectiveAccount?.accountType ?? accountHintType ?? undefined);
      const appliedInvertSigns = typeof invertSigns === 'boolean' ? invertSigns : suggestedInvertSigns;

      const preview = previewBankTransactions(rawRows, snapshot.rules, snapshot.transactions, snapshot.projects, {
        targetAccountId: effectiveAccountId,
        accounts: snapshot.accounts,
        invertSigns: appliedInvertSigns,
      });

      res.json({
        rows: preview,
        accountHintLast4,
        accountHintType,
        suggestedAccountId,
        suggestedInvertSigns,
        appliedInvertSigns,
      });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to parse bank export.' });
    }
  });

  app.post('/api/v1/bank-import/commit', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { fileName, sourceAccount, accountId, rows } = req.body ?? {};
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'No transactions selected for import.' });
        return;
      }
      const result = await store.commitBankImport({
        fileName: String(fileName || 'bank_export.csv'),
        sourceAccount: String(sourceAccount || 'Primary Checking'),
        accountId: accountId || null,
        rows,
        importedBy: req.authUser!.fullName,
      });
      res.status(201).json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to commit bank import.' });
    }
  });

  app.delete('/api/v1/bank-imports/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const result = await store.deleteBankImportBatch(String(req.params.id), req.authUser!.fullName);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to delete import batch.' });
    }
  });

  app.post('/api/v1/rules', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const {
        vendorPattern,
        matchMode,
        normalizedVendor,
        category,
        txType,
        isTaxDeductible,
        taxFlag,
        accountId,
        direction,
        minAmountCents,
        maxAmountCents,
        projectId,
        priority,
        explanation,
      } = req.body ?? {};
      if (typeof vendorPattern !== 'string' || vendorPattern.trim().length < 1) {
        res.status(400).json({ error: 'Match keyword or pattern is required.' });
        return;
      }
      if (typeof category !== 'string' || category.trim().length < 1) {
        res.status(400).json({ error: 'Category is required.' });
        return;
      }
      const allowedTxTypes = ['Income', 'Expense', 'Asset', 'Transfer', 'Equity', 'Liability', 'Refund'];
      if (txType !== undefined && !allowedTxTypes.includes(String(txType))) {
        res.status(400).json({ error: 'Invalid transaction type.' });
        return;
      }
      const rule = await store.createRule(
        {
          vendorPattern: vendorPattern.trim(),
          matchMode: matchMode || 'contains',
          normalizedVendor: typeof normalizedVendor === 'string' && normalizedVendor.trim() ? normalizedVendor.trim() : vendorPattern.trim(),
          category: category.trim(),
          txType: txType || 'Expense',
          isTaxDeductible: Boolean(isTaxDeductible),
          taxFlag: taxFlag || 'Operating Expense',
          accountId: accountId || null,
          direction: direction || 'any',
          minAmountCents: minAmountCents != null && minAmountCents !== '' ? Number(minAmountCents) : null,
          maxAmountCents: maxAmountCents != null && maxAmountCents !== '' ? Number(maxAmountCents) : null,
          projectId: projectId || null,
          priority: priority != null ? Number(priority) : 150,
          explanation: typeof explanation === 'string' ? explanation : '',
        },
        req.authUser!.fullName,
      );
      res.status(201).json({ rule });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create rule.' });
    }
  });

  app.patch('/api/v1/rules/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const allowedTxTypes = ['Income', 'Expense', 'Asset', 'Transfer', 'Equity', 'Liability', 'Refund'];
      if (req.body?.txType !== undefined && !allowedTxTypes.includes(String(req.body.txType))) {
        res.status(400).json({ error: 'Invalid transaction type.' });
        return;
      }
      const rule = await store.updateRule(String(req.params.id), req.body ?? {}, req.authUser!.fullName);
      res.json({ ok: true, rule });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update rule.' });
    }
  });

  app.delete('/api/v1/rules/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      await store.deleteRule(String(req.params.id), req.authUser!.fullName);
      res.json({ ok: true });
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Rule not found.' });
    }
  });

  app.post('/api/v1/rules/apply', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const result = await store.applyRulesToLedger(req.authUser!.fullName);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to apply rules.' });
    }
  });

  app.patch('/api/v1/transactions/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { category, taxFlag, isTaxDeductible, txType, accountId, projectId, confidenceLevel, reviewStatus, confidenceReason } = req.body ?? {};
      const allowedTxTypes = ['Income', 'Expense', 'Asset', 'Transfer', 'Equity', 'Liability', 'Refund'];
      const allowedConfidence = ['high', 'medium', 'low'];
      const allowedReview = ['verified', 'needs_review', 'ok'];
      if (txType !== undefined && !allowedTxTypes.includes(String(txType))) {
        res.status(400).json({ error: 'Invalid transaction type.' });
        return;
      }
      if (confidenceLevel !== undefined && !allowedConfidence.includes(String(confidenceLevel))) {
        res.status(400).json({ error: 'Invalid confidence level.' });
        return;
      }
      if (reviewStatus !== undefined && !allowedReview.includes(String(reviewStatus))) {
        res.status(400).json({ error: 'Invalid review status.' });
        return;
      }
      await store.updateTransactionCategory(
        String(req.params.id),
        {
          category: String(category || 'General Operating'),
          taxFlag: taxFlag || 'Operating Expense',
          isTaxDeductible: Boolean(isTaxDeductible),
          txType,
          accountId,
          projectId,
          confidenceLevel,
          reviewStatus,
          confidenceReason: typeof confidenceReason === 'string' ? confidenceReason : undefined,
        },
        req.authUser!.fullName,
      );
      res.json({ ok: true });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update transaction.' });
    }
  });

  app.delete('/api/v1/transactions/:id', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const result = await store.deleteTransactions([String(req.params.id)], req.authUser!.fullName);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to delete transaction.' });
    }
  });

  app.post('/api/v1/transactions/bulk-delete', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { ids } = req.body ?? {};
      if (!Array.isArray(ids) || ids.length === 0) {
        res.status(400).json({ error: 'Provide transaction IDs to delete.' });
        return;
      }
      const result = await store.deleteTransactions(ids.map(String), req.authUser!.fullName);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to delete selected transactions.' });
    }
  });

  app.post('/api/v1/transactions/reset', authenticateRequest, requireRoles(['admin', 'finance']), async (req: AuthenticatedRequest, res) => {
    try {
      const { resetAccountBalances, clearRules } = req.body ?? {};
      const result = await store.resetLedgerTransactions(
        {
          resetAccountBalances: Boolean(resetAccountBalances),
          clearRules: Boolean(clearRules),
        },
        req.authUser!.fullName,
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to reset ledger.' });
    }
  });

  app.get('/api/v1/financials/summary', authenticateRequest, async (_req: AuthenticatedRequest, res) => {
    try {
      const snapshot = await store.getWorkspaceSnapshot();
      const statements = computeFinancialStatements(
        snapshot.accounts,
        snapshot.transactions,
        snapshot.invoices,
        snapshot.bills,
      );
      res.json(statements);
    } catch {
      res.status(500).json({ error: 'Unable to compute financial statements.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite Dev Middleware vs Production Dist)
  // ---------------------------------------------------------------------------
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChartroomERP listening on http://0.0.0.0:${PORT} (${store.getRuntimeInfo().storageBackend})`);
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
