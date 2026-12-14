import React from 'react';
import { ArrowRight, Boxes, Database, Factory, Package, ShoppingCart } from 'lucide-react';
import type { ModuleId } from '../shared/types.ts';

interface FutureModuleViewProps {
  moduleId: 'future-products' | 'future-inventory' | 'future-purchasing' | 'future-manufacturing';
  onBackToProjects: () => void;
}

const MODULE_SPECS: Record<
  FutureModuleViewProps['moduleId'],
  {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    tables: string[];
    capabilities: string[];
    version1LinkLabel: string;
    version1Target: ModuleId;
  }
> = {
  'future-products': {
    title: 'Products & Multi-Level BOMs',
    subtitle: 'Scheduled for Version 2 · Database foundation already provisioned in PostgreSQL.',
    icon: Boxes,
    tables: ['products', 'documents', 'document_revisions'],
    capabilities: [
      'Products, assemblies, and subassemblies with independent revision trees',
      'Multi-level visual Bill of Materials with automatic purchased/manufactured cost rollups',
      'Direct links to controlled CAD drawings, test requirements, and supplier quotes',
    ],
    version1LinkLabel: 'View Controlled CAD & Specs in Documents',
    version1Target: 'documents',
  },
  'future-inventory': {
    title: 'Simple Inventory Control',
    subtitle: 'Scheduled for Version 2 · Zero-bloat stock tracking backed by full audit trail.',
    icon: Package,
    tables: ['inventory_items', 'audit_logs'],
    capabilities: [
      'On-hand, available, allocated, incoming, and reorder quantities on a single screen',
      'One-click Receive, Consume, and Adjust actions taking seconds',
      'Automatic project allocation without complex warehouse transfer ceremonies',
    ],
    version1LinkLabel: 'View Active Projects',
    version1Target: 'projects',
  },
  'future-purchasing': {
    title: 'Purchasing & Shortage Suggestions',
    subtitle: 'Scheduled for Version 2 · Explainable purchasing recommendations driven by project demand.',
    icon: ShoppingCart,
    tables: ['purchase_orders', 'bills', 'inventory_items'],
    capabilities: [
      'Suppliers, lead times, and part price history connected to BOMs',
      'Explainable purchasing recommendations generated from open projects and reorder points',
      'One-click Purchase Order creation and simple receiving workflow',
    ],
    version1LinkLabel: 'View Upcoming Bills & Expenses in Financials',
    version1Target: 'financials',
  },
  'future-manufacturing': {
    title: 'Manufacturing & Build Jobs',
    subtitle: 'Scheduled for Version 2 · Shop-floor build visibility without ERP bloat.',
    icon: Factory,
    tables: ['work_orders', 'projects', 'products'],
    capabilities: [
      'Work orders and build jobs linked directly to customer projects',
      'Clear view of what is being built, what is blocked, and which parts are missing',
      'Estimated completion dates updated automatically from lead times',
    ],
    version1LinkLabel: 'Track Manufacturing Runs in Projects',
    version1Target: 'projects',
  },
};

export const FutureModuleView: React.FC<FutureModuleViewProps> = ({
  moduleId,
  onBackToProjects,
}) => {
  const spec = MODULE_SPECS[moduleId];
  const Icon = spec.icon;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-mono text-sky-700 dark:text-sky-400 font-medium">
              Version 2 Roadmap Module
            </p>
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {spec.title}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{spec.subtitle}</p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Planned Capabilities
          </h2>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {spec.capabilities.map((cap) => (
              <li key={cap} className="flex items-start gap-2">
                <span className="text-sky-700 dark:text-sky-400 font-mono">-</span>
                <span>{cap}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Database className="w-4 h-4 shrink-0" />
            <span className="font-mono">
              Pre-provisioned SQL tables: {spec.tables.join(', ')}
            </span>
          </div>
          <button
            type="button"
            onClick={onBackToProjects}
            className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>Return to Active Projects</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
