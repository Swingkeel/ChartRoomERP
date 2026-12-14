import React, { useEffect, useState } from 'react';
import { Building2, Database, HardDrive, ImagePlus, Server, Shield, Terminal, Trash2, UserPlus } from 'lucide-react';
import { api } from '../lib/api.ts';
import { validateLogoDataUrl } from '../lib/branding.ts';
import type { User, UserRole, WorkspaceSnapshot } from '../shared/types.ts';
import { BrandMark } from './BrandMark.tsx';

interface SettingsViewProps {
  workspace: WorkspaceSnapshot;
  currentUser: User;
  onRefresh: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  workspace,
  currentUser,
  onRefresh,
}) => {
  const [companyName, setCompanyName] = useState(workspace.workspaceSettings.companyName);
  const [companyTagline, setCompanyTagline] = useState(workspace.workspaceSettings.companyTagline);
  const [pendingLogoDataUrl, setPendingLogoDataUrl] = useState<string | null>(null);
  const [clearLogo, setClearLogo] = useState(false);
  const [brandingSaving, setBrandingSaving] = useState(false);
  const [brandingError, setBrandingError] = useState<string | null>(null);
  const [brandingSuccess, setBrandingSuccess] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('engineer');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setCompanyName(workspace.workspaceSettings.companyName);
    setCompanyTagline(workspace.workspaceSettings.companyTagline);
    setPendingLogoDataUrl(null);
    setClearLogo(false);
  }, [workspace.workspaceSettings]);

  const previewLogoUrl = clearLogo
    ? null
    : pendingLogoDataUrl || workspace.workspaceSettings.logoUrl;

  const handleBrandingLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setBrandingError(null);
    setBrandingSuccess(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      try {
        validateLogoDataUrl(result);
        setPendingLogoDataUrl(result);
        setClearLogo(false);
      } catch (err) {
        setBrandingError(err instanceof Error ? err.message : 'Invalid logo image.');
      }
    };
    reader.onerror = () => {
      setBrandingError('Unable to read logo image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandingError(null);
    setBrandingSuccess(null);
    setBrandingSaving(true);
    try {
      await api.updateWorkspaceSettings({
        companyName,
        companyTagline,
        logoDataUrl: pendingLogoDataUrl,
        clearLogo,
      });
      setBrandingSuccess('Workspace branding updated across all sessions.');
      await onRefresh();
    } catch (err) {
      setBrandingError(err instanceof Error ? err.message : 'Unable to save workspace branding.');
    } finally {
      setBrandingSaving(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await api.createUser({ fullName, email, role, password });
      setFullName('');
      setEmail('');
      setPassword('');
      setSuccess('Team account created.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create user.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
          System Architecture, Branding & RBAC
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Self-hosted Ubuntu Server runtime, customizable company branding, separated storage layers, and team permissions.
        </p>
      </div>

      {/* Separated Layers Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Server className="w-4 h-4 text-sky-700" />
            Application Runtime
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2">
            ChartroomERP v{workspace.runtimeInfo.version}
          </p>
          <p className="text-xs font-mono text-slate-500 mt-1">
            REST API /{workspace.runtimeInfo.apiVersion} · Zero cloud lock-in
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Database className="w-4 h-4 text-sky-700" />
            Database Engine
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2">
            {workspace.runtimeInfo.storageBackend === 'postgresql'
              ? 'PostgreSQL (Docker Compose)'
              : 'Local Embedded Store (Preview)'}
          </p>
          <p className="text-xs font-mono text-slate-500 mt-1">
            Migrations: db/migrations/0001..0002.sql
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <HardDrive className="w-4 h-4 text-sky-700" />
            Separated Document Storage
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2 truncate">
            {workspace.runtimeInfo.documentStoragePath}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            SHA-256 content-addressed deduplication
          </p>
        </div>
      </div>

      {/* Workspace Branding Customization */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark
              companyName={companyName || workspace.workspaceSettings.companyName}
              logoUrl={previewLogoUrl}
              size="md"
            />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-sky-700 shrink-0" />
                Workspace Branding
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Customize the company name, tagline, and raster logo displayed across login and navigation.
              </p>
            </div>
          </div>
        </div>

        {currentUser.role === 'admin' ? (
          <form onSubmit={handleSaveBranding} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="settings-company-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Company / Workspace Name
                </label>
                <input
                  id="settings-company-name"
                  type="text"
                  required
                  minLength={2}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-company-tagline"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Business Tagline
                </label>
                <input
                  id="settings-company-tagline"
                  type="text"
                  value={companyTagline}
                  onChange={(e) => setCompanyTagline(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="settings-logo-upload"
                  className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-sky-700" />
                  <span>Upload Logo (PNG, JPEG, WebP)</span>
                </label>
                <input
                  id="settings-logo-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleBrandingLogoChange}
                  className="sr-only"
                />

                {previewLogoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingLogoDataUrl(null);
                      setClearLogo(true);
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Logo</span>
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={brandingSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
              >
                {brandingSaving ? 'Saving Branding...' : 'Save Branding'}
              </button>
            </div>

            {brandingError && <p className="text-xs text-red-600">{brandingError}</p>}
            {brandingSuccess && <p className="text-xs text-emerald-700">{brandingSuccess}</p>}
          </form>
        ) : (
          <div className="text-xs text-slate-500">
            Active workspace: <strong className="text-slate-800 dark:text-slate-200">{workspace.workspaceSettings.companyName}</strong> — {workspace.workspaceSettings.companyTagline} (Admin role required to edit).
          </div>
        )}
      </section>

      {/* Team & Role-Based Permissions */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Shield className="w-4 h-4 text-sky-700" />
              Users & Role-Based Permissions
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Scales cleanly from 1 founder to 100+ engineers, finance, and read-only reviewers.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
          {workspace.users.map((u) => (
            <div key={u.id} className="py-2.5 flex items-center justify-between">
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">{u.fullName}</p>
                <p className="text-xs text-slate-500 font-mono">{u.email}</p>
              </div>
              <span className="text-xs font-medium capitalize text-slate-700 dark:text-slate-300">
                {u.role}
              </span>
            </div>
          ))}
        </div>

        {currentUser.role === 'admin' && (
          <form onSubmit={handleAddUser} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              Add Team Member
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full Name"
                aria-label="New user full name"
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Work Email"
                aria-label="New user email"
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                aria-label="New user role"
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="engineer">Engineer (Projects, Docs, CRM)</option>
                <option value="finance">Finance (Bank Import, Financials)</option>
                <option value="admin">Admin (Full Access)</option>
                <option value="viewer">Viewer (Read Only)</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  aria-label="New user password"
                  className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Add
                </button>
              </div>
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
            {success && <p className="text-xs text-emerald-700">{success}</p>}
          </form>
        )}
      </section>

      {/* Ubuntu Server 24.04 LTS Operations Reference */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Terminal className="w-4 h-4 text-sky-700" />
          Ubuntu Server 24.04 LTS & Docker Compose Commands
        </h2>
        <div className="bg-slate-950 text-slate-100 rounded-lg p-4 font-mono text-xs space-y-1.5 overflow-x-auto">
          <p className="text-slate-400"># First-time guided setup on Linux server (generates secrets + starts Docker)</p>
          <p>./scripts/install.sh</p>
          <p className="text-slate-400 pt-2"># Start with optional Redis cache &amp; Nginx reverse proxy</p>
          <p>docker compose --profile cache --profile proxy up -d --build</p>
          <p className="text-slate-400 pt-2"># Automated backup (PostgreSQL dump + Document Storage tarball)</p>
          <p>./scripts/backup.sh /var/backups/chartroom-erp</p>
          <p className="text-slate-400 pt-2"># One-command backup-first upgrade from GitHub</p>
          <p>./scripts/upgrade.sh</p>
        </div>
      </section>
    </div>
  );
};
