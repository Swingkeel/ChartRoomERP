import React, { useState } from 'react';
import { ImagePlus, Lock, Server, ShieldCheck, X } from 'lucide-react';
import { api, setSessionToken } from '../lib/api.ts';
import { DEFAULT_COMPANY_NAME, DEFAULT_COMPANY_TAGLINE, validateLogoDataUrl } from '../lib/branding.ts';
import type { User, WorkspaceSettings } from '../shared/types.ts';
import { BrandMark } from './BrandMark.tsx';

interface AuthGateProps {
  initialized: boolean;
  workspaceSettings: WorkspaceSettings;
  onAuthenticated: (user: User) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  initialized,
  workspaceSettings,
  onAuthenticated,
}) => {
  const [companyName, setCompanyName] = useState(workspaceSettings.companyName || DEFAULT_COMPANY_NAME);
  const [companyTagline, setCompanyTagline] = useState(
    workspaceSettings.companyTagline || DEFAULT_COMPANY_TAGLINE,
  );
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoFileName, setLogoFileName] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [includeSampleData, setIncludeSampleData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const displayCompanyName = initialized
    ? workspaceSettings.companyName
    : companyName.trim() || DEFAULT_COMPANY_NAME;
  const displayTagline = initialized
    ? workspaceSettings.companyTagline
    : companyTagline.trim() || DEFAULT_COMPANY_TAGLINE;
  const displayLogoUrl = initialized ? workspaceSettings.logoUrl : logoDataUrl;

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      try {
        validateLogoDataUrl(result);
        setLogoDataUrl(result);
        setLogoFileName(file.name);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid logo image.');
      }
    };
    reader.onerror = () => {
      setError('Unable to read logo image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = initialized
        ? await api.login({ email, password })
        : await api.bootstrap({
            fullName,
            email,
            password,
            includeSampleData,
            companyName: companyName.trim() || DEFAULT_COMPANY_NAME,
            companyTagline: companyTagline.trim() || DEFAULT_COMPANY_TAGLINE,
            logoDataUrl,
          });
      setSessionToken(result.token);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <BrandMark companyName={displayCompanyName} logoUrl={displayLogoUrl} size="md" />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100 truncate">
              {displayCompanyName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {displayTagline}
            </p>
          </div>
        </div>

        <div className="mb-6 pb-5 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {initialized ? 'Sign in to workspace' : 'Initialize your workspace'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {initialized
              ? 'Authenticate with your local self-hosted account to access projects, documents, and financials.'
              : 'Configure your company branding and create the primary administrator account for this ChartroomERP instance.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!initialized && (
            <>
              <div>
                <label
                  htmlFor="auth-company-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Company / Workspace Name
                </label>
                <input
                  id="auth-company-name"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Acme Engineering LLC"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="auth-company-tagline"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Business Tagline
                  </label>
                  <input
                    id="auth-company-tagline"
                    type="text"
                    value={companyTagline}
                    onChange={(e) => setCompanyTagline(e.target.value)}
                    placeholder="Engineering & Manufacturing"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Company Logo (Optional)
                  </span>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="auth-company-logo"
                      className="flex-1 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5 truncate"
                    >
                      <ImagePlus className="w-3.5 h-3.5 shrink-0 text-sky-700" />
                      <span className="truncate">{logoFileName || 'PNG, JPG, WebP'}</span>
                    </label>
                    <input
                      id="auth-company-logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoFileChange}
                      className="sr-only"
                    />
                    {logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setLogoDataUrl(null);
                          setLogoFileName(null);
                        }}
                        aria-label="Remove uploaded logo"
                        className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-full-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Founder / Admin Name
                </label>
                <input
                  id="auth-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Morgan"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
            </>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Work Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@yourcompany.com"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={initialized ? 'Enter your password' : 'Create a password (min 6 chars)'}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

          {!initialized && (
            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSampleData}
                onChange={(e) => setIncludeSampleData(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-sky-700 focus:ring-sky-600"
              />
              <span className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Load sample engineering workspace (projects, CRM customers, drawings, and bank transactions)
              </span>
            </label>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-4 h-4 shrink-0" />
            {submitting
              ? 'Authenticating...'
              : initialized
                ? 'Sign In'
                : 'Initialize & Open Workspace'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <Server className="w-3.5 h-3.5" />
            ChartroomERP self-hosted auth
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            RBAC enforced
          </span>
        </div>
      </div>
    </div>
  );
};
