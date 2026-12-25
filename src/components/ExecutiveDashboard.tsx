import React, { useMemo } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { computeFinancialStatements, formatCurrency } from '../lib/financialEngine.ts';
import type { ModuleId, WorkspaceSnapshot } from '../shared/types.ts';

interface ExecutiveDashboardProps {
  workspace: WorkspaceSnapshot;
  onNavigate: (module: ModuleId) => void;
  onOpenProject: (projectId: string) => void;
  onOpenCompany: (companyId: string) => void;
  onStartNewProject: () => void;
}

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  workspace,
  onNavigate,
  onOpenProject,
  onOpenCompany,
  onStartNewProject,
}) => {
  const {
    financials,
    activeProjects,
    openQuotes,
    openPipelineCents,
    openOpportunitiesCents,
    openBills,
    openBillsCents,
    upcomingDeadlines,
    companyNameById,
    projectById,
    netHealthy,
  } = useMemo(() => {
    const computedFinancials = computeFinancialStatements(
      workspace.accounts,
      workspace.transactions,
      workspace.invoices,
      workspace.bills,
    );
    const active = workspace.projects.filter(
      (p) => p.status === 'Active' || p.status === 'In Review' || p.status === 'Planning' || p.status === 'Blocked',
    );
    const quotes = workspace.quotes.filter((q) => q.status === 'Sent' || q.status === 'Draft');
    const pipeline = quotes.reduce((sum, q) => sum + q.amountCents, 0);
    const opportunities = workspace.companies
      .filter((c) => c.pipelineStage === 'Qualified' || c.pipelineStage === 'Proposal')
      .reduce((sum, c) => sum + c.annualValueCents, 0);
    const bills = workspace.bills.filter((b) => b.status !== 'Paid');
    const billsTotal = bills.reduce((sum, b) => sum + b.amountCents, 0);
    const deadlines = workspace.milestones.filter((m) => m.status !== 'Completed').slice(0, 5);
    const companyMap = new Map(workspace.companies.map((c) => [c.id, c.name]));
    const projectMap = new Map(workspace.projects.map((p) => [p.id, p]));
    const healthy =
      computedFinancials.balanceSheet.cashAndCheckingCents > billsTotal &&
      active.every((p) => p.status !== 'Blocked');

    return {
      financials: computedFinancials,
      activeProjects: active,
      openQuotes: quotes,
      openPipelineCents: pipeline,
      openOpportunitiesCents: opportunities,
      openBills: bills,
      openBillsCents: billsTotal,
      upcomingDeadlines: deadlines,
      companyNameById: companyMap,
      projectById: projectMap,
      netHealthy: healthy,
    };
  }, [workspace]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Executive Overview
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {netHealthy
              ? 'Operations nominal: positive cash coverage, active engineering deliveries on schedule.'
              : 'Attention required: review blocked projects or upcoming payables below.'}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('bank-import')}
            className="px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Import Bank Export
          </button>
          <button
            type="button"
            onClick={onStartNewProject}
            className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Project
          </button>
        </div>
      </div>

      {/* Top 4-Column Executive Health Strip */}
      <section aria-label="Business health metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cash Position</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {formatCurrency(financials.balanceSheet.cashAndCheckingCents)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            AR {formatCurrency(financials.balanceSheet.accountsReceivableCents)} · Bills {formatCurrency(openBillsCents)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Revenue Pipeline</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {formatCurrency(openPipelineCents + openOpportunitiesCents)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            {openQuotes.length} open quotes · {formatCurrency(openPipelineCents)} quoted
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Projects</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {activeProjects.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            {upcomingDeadlines.length} open milestones · {workspace.documents.length} controlled docs
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Net Income (YTD)</p>
          <p
            className={`text-2xl font-semibold font-mono tabular-nums mt-2 ${
              financials.pnl.netIncomeCents >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {formatCurrency(financials.pnl.netIncomeCents)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            Tax-flagged {formatCurrency(financials.taxSummary.totalDeductibleCents)}
          </p>
        </div>
      </section>

      {/* Primary Focal Anchor: Active Projects Backbone */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Active Projects
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any project to inspect milestones, engineering documents, quotes, and expenses
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            All projects
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Code & Project</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Budget</th>
                <th className="py-2.5 px-4 text-right">Spent</th>
                <th className="py-2.5 px-5 text-right">Deadline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {workspace.projects.slice(0, 6).map((project) => {
                const customerName = project.companyId ? companyNameById.get(project.companyId) : 'Internal R&D';
                const statusColor =
                  project.status === 'Active'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : project.status === 'Blocked'
                      ? 'text-red-700 dark:text-red-400'
                      : project.status === 'In Review'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-600 dark:text-slate-400';

                return (
                  <tr
                    key={project.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="text-left group cursor-pointer"
                      >
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 mr-2">
                          {project.code}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-sky-700 dark:group-hover:text-sky-400">
                          {project.name}
                        </span>
                      </button>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {project.category} · Lead: {project.leadEngineer}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      {project.companyId ? (
                        <button
                          type="button"
                          onClick={() => onOpenCompany(project.companyId!)}
                          className="hover:text-sky-700 dark:hover:text-sky-400 hover:underline text-left cursor-pointer"
                        >
                          {customerName}
                        </button>
                      ) : (
                        <span className="text-slate-500">Internal R&D</span>
                      )}
                    </td>
                    <td className={`py-3 px-4 text-xs font-medium ${statusColor}`}>{project.status}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCurrency(project.budgetCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatCurrency(project.spentCents)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                      {project.deadline || '—'}
                    </td>
                  </tr>
                );
              })}
              {workspace.projects.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                    No projects created yet. Click New Project to start your first engineering workflow.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Secondary 3-Column Operational Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upcoming Deadlines */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upcoming Deadlines
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">{upcomingDeadlines.length} open</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {upcomingDeadlines.map((m) => {
              const proj = projectById.get(m.projectId);
              return (
                <div key={m.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenProject(m.projectId)}
                      className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 text-left truncate block max-w-full cursor-pointer"
                    >
                      {m.title}
                    </button>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {proj ? `${proj.code} · ` : ''}{m.status}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 shrink-0">
                    {m.dueDate || 'TBD'}
                  </span>
                </div>
              );
            })}
            {upcomingDeadlines.length === 0 && (
              <p className="text-xs text-slate-500 py-4">All current milestones are completed.</p>
            )}
          </div>
        </section>

        {/* Open Quotes & Upcoming Bills */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Quotes & Upcoming Bills
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('financials')}
              className="text-xs text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Financials
            </button>
          </div>
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Open Quotes</p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {openQuotes.slice(0, 3).map((q) => (
                  <div key={q.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{q.title}</p>
                      <p className="text-slate-500">{q.quoteNumber} · {companyNameById.get(q.companyId) ?? 'Customer'}</p>
                    </div>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 shrink-0">
                      {formatCurrency(q.amountCents)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Upcoming Bills</p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {openBills.slice(0, 3).map((b) => (
                  <div key={b.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{b.vendorName}</p>
                      <p className="text-slate-500">Due {b.dueDate} · {b.status}</p>
                    </div>
                    <span className="font-mono tabular-nums font-medium text-amber-700 dark:text-amber-400 shrink-0">
                      {formatCurrency(b.amountCents)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Recent Activity & Operations Readiness */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h2>
            <span className="text-xs text-slate-500">Audit trail</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {workspace.auditLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="py-2.5 first:pt-0 text-xs">
                <p className="text-slate-800 dark:text-slate-200 leading-snug">{log.summary}</p>
                <p className="text-slate-500 mt-0.5">
                  {log.actorLabel} · {new Date(log.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Operations Modules (v2 Roadmap)
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => onNavigate('future-manufacturing')}
                className="p-2 text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200 block">Manufacturing</span>
                <span className="text-slate-500">Schema ready</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('future-inventory')}
                className="p-2 text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200 block">Inventory & POs</span>
                <span className="text-slate-500">Schema ready</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
