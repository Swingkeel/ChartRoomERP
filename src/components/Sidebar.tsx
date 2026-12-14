import React from 'react';
import {
  Boxes,
  Building2,
  Factory,
  FileCheck2,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  LogOut,
  Moon,
  Package,
  Settings,
  ShoppingCart,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { DEFAULT_COMPANY_NAME } from '../lib/branding.ts';
import type { ModuleId, User, WorkspaceSettings } from '../shared/types.ts';
import { BrandMark } from './BrandMark.tsx';

interface SidebarProps {
  activeModule: ModuleId;
  onSelectModule: (module: ModuleId) => void;
  user: User;
  workspaceSettings: WorkspaceSettings;
  onLogout: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const CORE_NAV: Array<{ id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'crm', label: 'CRM', icon: Building2 },
  { id: 'documents', label: 'Documents', icon: FileCheck2 },
  { id: 'bank-import', label: 'Bank Import', icon: Upload },
  { id: 'financials', label: 'Financials', icon: Landmark },
];

const ROADMAP_NAV: Array<{ id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'future-products', label: 'Products & BOMs', icon: Boxes },
  { id: 'future-inventory', label: 'Inventory', icon: Package },
  { id: 'future-purchasing', label: 'Purchasing', icon: ShoppingCart },
  { id: 'future-manufacturing', label: 'Manufacturing', icon: Factory },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeModule,
  onSelectModule,
  user,
  workspaceSettings,
  onLogout,
  darkMode,
  onToggleDarkMode,
  mobileOpen,
  onCloseMobile,
}) => {
  const handleSelect = (id: ModuleId) => {
    onSelectModule(id);
    onCloseMobile();
  };

  const showPlatformSublabel =
    workspaceSettings.companyName.trim().toLowerCase() !== DEFAULT_COMPANY_NAME.toLowerCase();

  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 w-60 select-none">
      <div className="flex items-center justify-between px-4 h-14 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark
            companyName={workspaceSettings.companyName}
            logoUrl={workspaceSettings.logoUrl}
            size="sm"
          />
          <div className="min-w-0">
            <span className="block font-display font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
              {workspaceSettings.companyName}
            </span>
            {showPlatformSublabel && (
              <span className="block text-[10px] text-slate-400 truncate">
                ChartroomERP
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Primary modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div>
          <p className="px-2.5 mb-2 text-xs font-medium text-slate-400 dark:text-slate-500">
            Version 1 Core
          </p>
          <div className="space-y-0.5">
            {CORE_NAV.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-700 dark:text-sky-400' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="px-2.5 mb-2 text-xs font-medium text-slate-400 dark:text-slate-500">
            Version 2 Roadmap
          </p>
          <div className="space-y-0.5">
            {ROADMAP_NAV.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0 text-slate-400" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">v2</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleSelect('settings')}
            className={`flex-1 flex items-center gap-2 px-2.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeModule === 'settings'
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>System & Users</span>
          </button>
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {user.fullName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
              {user.role}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
};
