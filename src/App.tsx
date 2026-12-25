import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Search } from 'lucide-react';
import { api, setSessionToken } from './lib/api.ts';
import { normalizeWorkspaceBranding } from './lib/branding.ts';
import type { ModuleId, User, WorkspaceSettings, WorkspaceSnapshot } from './shared/types.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ExecutiveDashboard } from './components/ExecutiveDashboard.tsx';

const ProjectsView = lazy(() => import('./components/ProjectsView.tsx').then((m) => ({ default: m.ProjectsView })));
const CrmView = lazy(() => import('./components/CrmView.tsx').then((m) => ({ default: m.CrmView })));
const DocumentsView = lazy(() => import('./components/DocumentsView.tsx').then((m) => ({ default: m.DocumentsView })));
const BankImportView = lazy(() => import('./components/BankImportView.tsx').then((m) => ({ default: m.BankImportView })));
const FinancialsView = lazy(() => import('./components/FinancialsView.tsx').then((m) => ({ default: m.FinancialsView })));
const FutureModuleView = lazy(() => import('./components/FutureModuleView.tsx').then((m) => ({ default: m.FutureModuleView })));
const SettingsView = lazy(() => import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView })));

const MODULE_TITLES: Record<ModuleId, string> = {
  dashboard: 'Executive Dashboard',
  projects: 'Projects',
  crm: 'CRM & Customer 360',
  documents: 'Engineering Documents',
  'bank-import': 'Bank Import Automation',
  financials: 'Financials & Tax',
  'future-products': 'Products & BOMs (v2)',
  'future-inventory': 'Inventory (v2)',
  'future-purchasing': 'Purchasing (v2)',
  'future-manufacturing': 'Manufacturing (v2)',
  settings: 'System & Users',
};

export default function App() {
  const [authInitialized, setAuthInitialized] = useState<boolean | null>(null);
  const [authBranding, setAuthBranding] = useState<WorkspaceSettings>(() => normalizeWorkspaceBranding());
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const activeBranding = workspace?.workspaceSettings ?? authBranding;

  useEffect(() => {
    document.title =
      activeBranding.companyName.toLowerCase() === 'chartroomerp'
        ? 'ChartroomERP — Business Operating System'
        : `${activeBranding.companyName} — ChartroomERP`;
  }, [activeBranding.companyName]);

  useEffect(() => {
    const existing = document.getElementById('app-favicon') as HTMLLinkElement | null;
    if (activeBranding.logoUrl) {
      if (existing) {
        existing.href = activeBranding.logoUrl;
      } else {
        const link = document.createElement('link');
        link.id = 'app-favicon';
        link.rel = 'icon';
        link.href = activeBranding.logoUrl;
        document.head.appendChild(link);
      }
    } else if (existing) {
      existing.remove();
    }
  }, [activeBranding.logoUrl]);

  useEffect(() => {
    api
      .getAuthStatus()
      .then((res) => {
        setAuthInitialized(res.initialized);
        setAuthBranding(res.workspaceSettings);
      })
      .catch(() => setAuthInitialized(false));
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const snap = await api.getWorkspace();
      setWorkspace(snap);
      setAuthBranding(snap.workspaceSettings);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to load workspace.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (currentUser) {
      void refreshWorkspace();
    }
  }, [currentUser, refreshWorkspace]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore logout network error
    }
    setSessionToken(null);
    setCurrentUser(null);
    setWorkspace(null);
    const status = await api.getAuthStatus().catch(() => null);
    setAuthInitialized(status ? status.initialized : true);
    if (status?.workspaceSettings) {
      setAuthBranding(status.workspaceSettings);
    }
  };

  const openProject = useCallback((projectId: string) => {
    setSelectedProjectId(projectId);
    setActiveModule('projects');
  }, []);

  const openCompany = useCallback((companyId: string) => {
    setSelectedCompanyId(companyId);
    setActiveModule('crm');
  }, []);

  const openDocument = useCallback((docId: string) => {
    setSelectedDocId(docId);
    setActiveModule('documents');
  }, []);

  const trimmedQuery = globalQuery.trim().toLowerCase();
  const quickSearchMatches = useMemo(() => {
    if (!workspace || trimmedQuery.length <= 1) return [];
    return [
      ...workspace.projects
        .filter(
          (p) =>
            p.name.toLowerCase().includes(trimmedQuery) ||
            p.code.toLowerCase().includes(trimmedQuery),
        )
        .slice(0, 3)
        .map((p) => ({
          id: p.id,
          label: `${p.code} · ${p.name}`,
          type: 'Project',
          action: () => {
            setGlobalQuery('');
            setSearchFocused(false);
            openProject(p.id);
          },
        })),
      ...workspace.companies
        .filter((c) => c.name.toLowerCase().includes(trimmedQuery))
        .slice(0, 3)
        .map((c) => ({
          id: c.id,
          label: c.name,
          type: 'Customer',
          action: () => {
            setGlobalQuery('');
            setSearchFocused(false);
            openCompany(c.id);
          },
        })),
      ...workspace.documents
        .filter(
          (d) =>
            d.title.toLowerCase().includes(trimmedQuery) ||
            d.docNumber.toLowerCase().includes(trimmedQuery),
        )
        .slice(0, 3)
        .map((d) => ({
          id: d.id,
          label: `${d.docNumber} · ${d.title}`,
          type: 'Document',
          action: () => {
            setGlobalQuery('');
            setSearchFocused(false);
            openDocument(d.id);
          },
        })),
    ];
  }, [workspace, trimmedQuery, openProject, openCompany, openDocument]);

  if (authInitialized === null) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        Loading ChartroomERP...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGate
        initialized={authInitialized}
        workspaceSettings={authBranding}
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setAuthInitialized(true);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activeModule={activeModule}
        onSelectModule={(mod) => {
          setActiveModule(mod);
          if (mod !== 'projects') setShowCreateProject(false);
        }}
        user={currentUser}
        workspaceSettings={activeBranding}
        onLogout={handleLogout}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Workspace Top Bar */}
        <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-600 dark:text-slate-300 truncate">
              <span className="text-slate-400">{activeBranding.companyName}</span>
              <span className="mx-2 text-slate-300 dark:text-slate-700">/</span>
              <span className="text-slate-900 dark:text-slate-100">{MODULE_TITLES[activeModule]}</span>
            </div>
          </div>

          {/* Fast Global Search */}
          <div ref={searchContainerRef} className="relative w-40 sm:w-80 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={globalQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setGlobalQuery(e.target.value);
                setSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchFocused(false);
                  e.currentTarget.blur();
                }
              }}
              placeholder="Jump to project, customer, doc..."
              aria-label="Global workspace search"
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            {searchFocused && trimmedQuery.length > 1 && (
              <div className="absolute right-0 left-0 top-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg z-40 divide-y divide-slate-100 dark:divide-slate-800">
                {quickSearchMatches.length > 0 ? (
                  quickSearchMatches.map((m) => (
                    <button
                      key={`${m.type}-${m.id}`}
                      type="button"
                      onClick={m.action}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {m.label}
                      </span>
                      <span className="text-slate-400 shrink-0">{m.type}</span>
                    </button>
                  ))
                ) : (
                  <p className="px-3 py-2.5 text-xs text-slate-500">No matches for &ldquo;{globalQuery.trim()}&rdquo;.</p>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {workspaceError && (
            <div
              role="alert"
              className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-4"
            >
              <span>{workspaceError}</span>
              <button
                type="button"
                onClick={() => void refreshWorkspace()}
                className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-100/60 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {loadingWorkspace && !workspace ? (
            <div className="space-y-4">
              <div className="h-8 w-56 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
                ))}
              </div>
            </div>
          ) : (
            workspace && (
              <Suspense
                fallback={
                  <div className="space-y-4" aria-busy="true">
                    <div className="h-8 w-56 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
                    <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
                  </div>
                }
              >
                {activeModule === 'dashboard' && (
                  <ExecutiveDashboard
                    workspace={workspace}
                    onNavigate={setActiveModule}
                    onOpenProject={openProject}
                    onOpenCompany={openCompany}
                    onStartNewProject={() => {
                      setSelectedProjectId(null);
                      setShowCreateProject(true);
                      setActiveModule('projects');
                    }}
                  />
                )}

                {activeModule === 'projects' && (
                  <ProjectsView
                    workspace={workspace}
                    selectedProjectId={selectedProjectId}
                    onSelectProject={setSelectedProjectId}
                    showCreateModal={showCreateProject}
                    onSetShowCreateModal={setShowCreateProject}
                    onRefresh={refreshWorkspace}
                    onOpenDocument={openDocument}
                    onOpenCompany={openCompany}
                  />
                )}

                {activeModule === 'crm' && (
                  <CrmView
                    workspace={workspace}
                    selectedCompanyId={selectedCompanyId}
                    onSelectCompany={setSelectedCompanyId}
                    onRefresh={refreshWorkspace}
                    onOpenProject={openProject}
                    onOpenDocument={openDocument}
                  />
                )}

                {activeModule === 'documents' && (
                  <DocumentsView
                    workspace={workspace}
                    selectedDocId={selectedDocId}
                    onSelectDoc={setSelectedDocId}
                    onRefresh={refreshWorkspace}
                    onOpenProject={openProject}
                  />
                )}

                {activeModule === 'bank-import' && (
                  <BankImportView
                    workspace={workspace}
                    onRefresh={refreshWorkspace}
                    onDoneNavigateFinancials={() => setActiveModule('financials')}
                  />
                )}

                {activeModule === 'financials' && (
                  <FinancialsView
                    workspace={workspace}
                    onRefresh={refreshWorkspace}
                    onGoToBankImport={() => setActiveModule('bank-import')}
                  />
                )}

                {(activeModule === 'future-products' ||
                  activeModule === 'future-inventory' ||
                  activeModule === 'future-purchasing' ||
                  activeModule === 'future-manufacturing') && (
                  <FutureModuleView
                    moduleId={activeModule}
                    onBackToProjects={() => setActiveModule('projects')}
                  />
                )}

                {activeModule === 'settings' && (
                  <SettingsView
                    workspace={workspace}
                    currentUser={currentUser}
                    onRefresh={refreshWorkspace}
                  />
                )}
              </Suspense>
            )
          )}
        </main>
      </div>
    </div>
  );
}
