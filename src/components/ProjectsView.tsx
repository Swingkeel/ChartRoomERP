import React, { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileText, Plus, Search } from 'lucide-react';
import { api } from '../lib/api.ts';
import { formatCurrency } from '../lib/financialEngine.ts';
import type { Project, ProjectMilestone, WorkspaceSnapshot } from '../shared/types.ts';

interface ProjectsViewProps {
  workspace: WorkspaceSnapshot;
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  showCreateModal: boolean;
  onSetShowCreateModal: (open: boolean) => void;
  onRefresh: () => Promise<void>;
  onOpenDocument: (docId: string) => void;
  onOpenCompany: (companyId: string) => void;
}

const STATUS_FILTERS: Array<'All' | Project['status']> = ['All', 'Active', 'In Review', 'Planning', 'Blocked', 'Completed'];

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  workspace,
  selectedProjectId,
  onSelectProject,
  showCreateModal,
  onSetShowCreateModal,
  onRefresh,
  onOpenDocument,
  onOpenCompany,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | Project['status']>('All');
  const [error, setError] = useState<string | null>(null);

  // Create Project form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Project['category']>('Subsea Product');
  const [status, setStatus] = useState<Project['status']>('Active');
  const [companyId, setCompanyId] = useState<string>(workspace.companies[0]?.id ?? '');
  const [budgetDollars, setBudgetDollars] = useState('25000');
  const [deadline, setDeadline] = useState('2027-02-01');
  const [summary, setSummary] = useState('');
  const [creating, setCreating] = useState(false);

  // Hub inline add states
  const [msTitle, setMsTitle] = useState('');
  const [msDueDate, setMsDueDate] = useState('2027-01-15');
  const [itemType, setItemType] = useState('Design Review');
  const [itemTitle, setItemTitle] = useState('');
  const [itemDesc, setItemDesc] = useState('');

  const companyById = useMemo(
    () => new Map(workspace.companies.map((c) => [c.id, c])),
    [workspace.companies],
  );

  const filteredProjects = useMemo(() => {
    return workspace.projects.filter((p) => {
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const compName = p.companyId ? companyById.get(p.companyId)?.name.toLowerCase() ?? '' : '';
        return (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          compName.includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [workspace.projects, statusFilter, search, companyById]);

  const activeProject = workspace.projects.find((p) => p.id === selectedProjectId) ?? null;

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const budgetCents = Math.round(Number.parseFloat(budgetDollars || '0') * 100);
      const res = await api.createProject({
        name,
        category,
        status,
        companyId: companyId || null,
        budgetCents: Number.isNaN(budgetCents) ? 0 : budgetCents,
        deadline,
        leadEngineer: 'Connor Whitenack',
        summary,
        notes: '',
      });
      setName('');
      setSummary('');
      onSetShowCreateModal(false);
      await onRefresh();
      onSelectProject(res.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (projectId: string, nextStatus: Project['status']) => {
    try {
      await api.updateProjectStatus(projectId, nextStatus);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !msTitle.trim()) return;
    try {
      await api.createMilestone(activeProject.id, {
        title: msTitle.trim(),
        dueDate: msDueDate,
        status: 'Pending',
        owner: activeProject.leadEngineer,
      });
      setMsTitle('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add milestone.');
    }
  };

  const handleCycleMilestone = async (ms: ProjectMilestone) => {
    const next: ProjectMilestone['status'] =
      ms.status === 'Pending'
        ? 'In Progress'
        : ms.status === 'In Progress'
          ? 'Completed'
          : 'Pending';
    await api.toggleMilestone(ms.id, next);
    await onRefresh();
  };

  const handleAddProjectItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !itemTitle.trim()) return;
    await api.createProjectItem(activeProject.id, {
      itemType,
      title: itemTitle.trim(),
      description: itemDesc.trim(),
      status: 'Open',
      severity: itemType === 'Risk' ? 'Medium' : undefined,
    });
    setItemTitle('');
    setItemDesc('');
    await onRefresh();
  };

  if (activeProject) {
    const customer = activeProject.companyId ? companyById.get(activeProject.companyId) : null;
    const milestones = workspace.milestones.filter((m) => m.projectId === activeProject.id);
    const items = workspace.projectItems.filter((i) => i.projectId === activeProject.id);
    const docs = workspace.documents.filter((d) => d.projectId === activeProject.id);
    const quotes = workspace.quotes.filter((q) => q.projectId === activeProject.id);
    const txs = workspace.transactions.filter((t) => t.projectId === activeProject.id);

    const budgetPct =
      activeProject.budgetCents > 0
        ? Math.min(100, Math.round((activeProject.spentCents / activeProject.budgetCents) * 100))
        : 0;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectProject(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to all projects
            </button>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="font-mono text-sm text-sky-700 dark:text-sky-400 font-semibold">
                {activeProject.code}
              </span>
              <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {activeProject.name}
              </h1>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeProject.category} · Lead: {activeProject.leadEngineer} · Customer:{' '}
              {customer ? (
                <button
                  type="button"
                  onClick={() => onOpenCompany(customer.id)}
                  className="text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  {customer.name}
                </button>
              ) : (
                'Internal R&D'
              )}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label htmlFor="project-status-select" className="text-xs text-slate-500">
              Status
            </label>
            <select
              id="project-status-select"
              value={activeProject.status}
              onChange={(e) => handleStatusChange(activeProject.id, e.target.value as Project['status'])}
              className="px-3 py-1.5 text-sm font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {(['Planning', 'Active', 'In Review', 'Blocked', 'Completed', 'On Hold'] as const).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Project Summary & Budget Strip */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Budget</p>
            <p className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {formatCurrency(activeProject.budgetCents)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Tracked Spend ({budgetPct}%)</p>
            <p className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {formatCurrency(activeProject.spentCents)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Target Deadline</p>
            <p className="text-lg font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {activeProject.deadline || 'Unscheduled'}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Linked Records</p>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-2">
              {docs.length} docs · {quotes.length} quotes · {txs.length} txns
            </p>
          </div>
        </div>

        {activeProject.summary && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-xs font-medium text-slate-500 mb-1.5">Scope & Engineering Notes</h2>
            <p className="text-sm text-slate-800 dark:text-slate-200">{activeProject.summary}</p>
            {activeProject.notes && (
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-2">{activeProject.notes}</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Milestones */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Milestones & Schedule
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 mb-4">
              {milestones.map((ms) => (
                <div key={ms.id} className="py-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleCycleMilestone(ms)}
                    className="flex items-center gap-2.5 text-left group cursor-pointer"
                  >
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        ms.status === 'Completed'
                          ? 'text-emerald-600'
                          : ms.status === 'At Risk'
                            ? 'text-red-600'
                            : 'text-slate-300 dark:text-slate-600 group-hover:text-sky-600'
                      }`}
                    />
                    <div>
                      <p
                        className={`text-sm ${
                          ms.status === 'Completed'
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 dark:text-slate-100 font-medium'
                        }`}
                      >
                        {ms.title}
                      </p>
                      <p className="text-xs text-slate-500">{ms.status}</p>
                    </div>
                  </button>
                  <span className="font-mono tabular-nums text-xs text-slate-500">{ms.dueDate || '—'}</span>
                </div>
              ))}
              {milestones.length === 0 && (
                <p className="text-xs text-slate-500 py-3">No milestones scheduled yet.</p>
              )}
            </div>

            <form onSubmit={handleAddMilestone} className="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <input
                type="text"
                value={msTitle}
                onChange={(e) => setMsTitle(e.target.value)}
                placeholder="Add milestone..."
                aria-label="New milestone title"
                className="flex-1 min-w-[160px] px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="date"
                value={msDueDate}
                onChange={(e) => setMsDueDate(e.target.value)}
                aria-label="Milestone due date"
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
              >
                Add
              </button>
            </form>
          </section>

          {/* Design Reviews, Requirements, Risks, Deliverables */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Design Reviews, Risks & Deliverables
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 mb-4">
              {items.map((item) => (
                <div key={item.id} className="py-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-0.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {item.itemType}
                      {item.severity ? ` · ${item.severity} severity` : ''}
                    </span>
                    <span>{item.status}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{item.title}</p>
                  {item.description && <p className="text-xs text-slate-500 mt-0.5">{item.description}</p>}
                </div>
              ))}
              {items.length === 0 && (
                <p className="text-xs text-slate-500 py-3">No design reviews, risks, or deliverables logged yet.</p>
              )}
            </div>

            <form onSubmit={handleAddProjectItem} className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex gap-2">
                <select
                  value={itemType}
                  onChange={(e) => setItemType(e.target.value)}
                  aria-label="Engineering item type"
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="Design Review">Design Review</option>
                  <option value="Requirement">Requirement</option>
                  <option value="Risk">Risk</option>
                  <option value="Deliverable">Deliverable</option>
                </select>
                <input
                  type="text"
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  placeholder="Title..."
                  aria-label="Engineering item title"
                  className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                >
                  Log
                </button>
              </div>
              <input
                type="text"
                value={itemDesc}
                onChange={(e) => setItemDesc(e.target.value)}
                placeholder="Notes or acceptance criteria (optional)"
                aria-label="Engineering item notes"
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </form>
          </section>

          {/* Connected Documents */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Connected Engineering Documents
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {docs.map((doc) => (
                <div key={doc.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id)}
                      className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 flex items-center gap-2 text-left cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{doc.title}</span>
                    </button>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      {doc.docNumber} · Rev {doc.currentRevision} · {doc.releaseState}
                    </p>
                  </div>
                </div>
              ))}
              {docs.length === 0 && (
                <p className="text-xs text-slate-500 py-3">No documents linked to this project yet.</p>
              )}
            </div>
          </section>

          {/* Connected Quotes & Financial Transactions */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Connected Quotes & Transactions
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {quotes.map((q) => (
                <div key={q.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{q.quoteNumber} · {q.title}</p>
                    <p className="text-slate-500">Quote status: {q.status}</p>
                  </div>
                  <span className="font-mono tabular-nums font-medium">{formatCurrency(q.amountCents)}</span>
                </div>
              ))}
              {txs.map((t) => (
                <div key={t.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{t.vendorName}</p>
                    <p className="text-slate-500 font-mono">{t.txDate} · {t.category}</p>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-medium ${
                      t.amountCents >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatCurrency(t.amountCents)}
                  </span>
                </div>
              ))}
              {quotes.length === 0 && txs.length === 0 && (
                <p className="text-xs text-slate-500 py-3">No quotes or financial transactions linked yet.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Projects</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Projects connect customers, engineering drawings, milestones, quotes, and expenses.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSetShowCreateModal(true)}
          className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {showCreateModal && (
        <form
          onSubmit={handleCreateProject}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Create New Project
            </h2>
            <button
              type="button"
              onClick={() => onSetShowCreateModal(false)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="new-project-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Project Name
              </label>
              <input
                id="new-project-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., 3000m Strobe Beacon Prototype"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="new-project-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Category
              </label>
              <select
                id="new-project-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as Project['category'])}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Subsea Product">Subsea Product</option>
                <option value="Engineering Contract">Engineering Contract</option>
                <option value="Manufacturing Run">Manufacturing Run</option>
                <option value="R&D">R&D</option>
                <option value="Product Launch">Product Launch</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-project-customer" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Customer
              </label>
              <select
                id="new-project-customer"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Internal R&D (No Customer)</option>
                {workspace.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-project-budget" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Budget (USD)
              </label>
              <input
                id="new-project-budget"
                type="number"
                min="0"
                step="100"
                value={budgetDollars}
                onChange={(e) => setBudgetDollars(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="new-project-deadline" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Target Deadline
              </label>
              <input
                id="new-project-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="new-project-summary" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Scope Summary
              </label>
              <input
                id="new-project-summary"
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Key deliverables, depth rating, or customer objective"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="new-project-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Initial Status
              </label>
              <select
                id="new-project-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as Project['status'])}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Active">Active</option>
                <option value="Planning">Planning</option>
                <option value="In Review">In Review</option>
              </select>
            </div>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
            >
              {creating ? 'Saving...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            aria-label="Search projects"
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
      </div>

      {/* Projects Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Project</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Budget</th>
                <th className="py-3 px-5 text-right">Deadline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filteredProjects.map((project) => (
                <tr key={project.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-3.5 px-5">
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 text-left cursor-pointer"
                    >
                      <span className="font-mono text-xs text-slate-500 mr-2">{project.code}</span>
                      {project.name}
                    </button>
                    {project.summary && (
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{project.summary}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">
                    {project.companyId ? companyById.get(project.companyId)?.name : 'Internal R&D'}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">{project.category}</td>
                  <td className="py-3.5 px-4 text-xs font-medium text-slate-800 dark:text-slate-200">{project.status}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatCurrency(project.budgetCents)}
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono tabular-nums text-xs text-slate-500">
                    {project.deadline || '—'}
                  </td>
                </tr>
              ))}
              {filteredProjects.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    No matching projects found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
