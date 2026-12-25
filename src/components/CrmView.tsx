import React, { useMemo, useState } from 'react';
import { Mail, MessageSquare, Phone, Plus, Search, UserPlus } from 'lucide-react';
import { api } from '../lib/api.ts';
import { formatCurrency } from '../lib/financialEngine.ts';
import type { WorkspaceSnapshot } from '../shared/types.ts';

interface CrmViewProps {
  workspace: WorkspaceSnapshot;
  selectedCompanyId: string | null;
  onSelectCompany: (id: string) => void;
  onRefresh: () => Promise<void>;
  onOpenProject: (projectId: string) => void;
  onOpenDocument: (docId: string) => void;
}

export const CrmView: React.FC<CrmViewProps> = ({
  workspace,
  selectedCompanyId,
  onSelectCompany,
  onRefresh,
  onOpenProject,
  onOpenDocument,
}) => {
  const [search, setSearch] = useState('');
  const [showNewCompany, setShowNewCompany] = useState(false);
  const [showNewQuote, setShowNewQuote] = useState(false);
  const [showNewContact, setShowNewContact] = useState(false);

  // New company form
  const [compName, setCompName] = useState('');
  const [compIndustry, setCompIndustry] = useState('');
  const [compStage, setCompStage] = useState('Qualified');
  const [compValue, setCompValue] = useState('50000');

  // New interaction form
  const [channel, setChannel] = useState<'Note' | 'Email' | 'Meeting' | 'Call'>('Note');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  // New quote form
  const [quoteTitle, setQuoteTitle] = useState('');
  const [quoteAmount, setQuoteAmount] = useState('18000');
  const [quoteProjectId, setQuoteProjectId] = useState('');

  // New contact form
  const [contactName, setContactName] = useState('');
  const [contactTitle, setContactTitle] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [crmError, setCrmError] = useState<string | null>(null);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return workspace.companies;
    return workspace.companies.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.industry.toLowerCase().includes(q) ||
        c.pipelineStage.toLowerCase().includes(q),
    );
  }, [workspace.companies, search]);

  const activeCompany =
    workspace.companies.find((c) => c.id === selectedCompanyId) ??
    filteredCompanies[0] ??
    null;

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compName.trim()) return;
    setCrmError(null);
    try {
      await api.createCompany({
        name: compName.trim(),
        industry: compIndustry.trim() || 'Ocean Technology',
        website: '',
        pipelineStage: compStage,
        annualValueCents: Math.round(Number.parseFloat(compValue || '0') * 100),
        billingAddress: '',
        notes: '',
      });
      setCompName('');
      setCompIndustry('');
      setShowNewCompany(false);
      await onRefresh();
    } catch (err) {
      setCrmError(err instanceof Error ? err.message : 'Unable to create customer.');
    }
  };

  const handleLogInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany || !subject.trim()) return;
    setCrmError(null);
    try {
      await api.createInteraction({
        companyId: activeCompany.id,
        channel,
        subject: subject.trim(),
        body: body.trim(),
      });
      setSubject('');
      setBody('');
      await onRefresh();
    } catch (err) {
      setCrmError(err instanceof Error ? err.message : 'Unable to log interaction.');
    }
  };

  const handleCreateQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany || !quoteTitle.trim()) return;
    setCrmError(null);
    const defaultValidUntil = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    try {
      await api.createQuote({
        companyId: activeCompany.id,
        projectId: quoteProjectId || null,
        title: quoteTitle.trim(),
        amountCents: Math.round(Number.parseFloat(quoteAmount || '0') * 100),
        status: 'Sent',
        validUntil: defaultValidUntil,
        notes: '',
      });
      setQuoteTitle('');
      setShowNewQuote(false);
      await onRefresh();
    } catch (err) {
      setCrmError(err instanceof Error ? err.message : 'Unable to create quote.');
    }
  };

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany || !contactName.trim()) return;
    setCrmError(null);
    try {
      await api.createContact({
        companyId: activeCompany.id,
        fullName: contactName.trim(),
        title: contactTitle.trim(),
        email: contactEmail.trim(),
        phone: '',
        isPrimary: false,
      });
      setContactName('');
      setContactTitle('');
      setContactEmail('');
      setShowNewContact(false);
      await onRefresh();
    } catch (err) {
      setCrmError(err instanceof Error ? err.message : 'Unable to create contact.');
    }
  };

  const companyContacts = activeCompany
    ? workspace.contacts.filter((c) => c.companyId === activeCompany.id)
    : [];
  const companyProjects = activeCompany
    ? workspace.projects.filter((p) => p.companyId === activeCompany.id)
    : [];
  const companyQuotes = activeCompany
    ? workspace.quotes.filter((q) => q.companyId === activeCompany.id)
    : [];
  const companyDocs = activeCompany
    ? workspace.documents.filter((d) => d.companyId === activeCompany.id)
    : [];
  const companyInvoices = activeCompany
    ? workspace.invoices.filter((i) => i.companyId === activeCompany.id)
    : [];
  const companyInteractions = activeCompany
    ? workspace.interactions.filter((i) => i.companyId === activeCompany.id)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            CRM & Customer 360
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Companies, contacts, quotes, drawings, invoices, and communication history in one unified view.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewCompany((v) => !v)}
          className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Customer
        </button>
      </div>

      {crmError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{crmError}</span>
          <button
            type="button"
            onClick={() => setCrmError(null)}
            className="text-red-600 dark:text-red-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {showNewCompany && (
        <form
          onSubmit={handleCreateCompany}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end"
        >
          <div>
            <label htmlFor="crm-comp-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Company Name
            </label>
            <input
              id="crm-comp-name"
              type="text"
              required
              value={compName}
              onChange={(e) => setCompName(e.target.value)}
              placeholder="e.g., Abyssal Sensors Inc"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="crm-comp-industry" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Industry
            </label>
            <input
              id="crm-comp-industry"
              type="text"
              value={compIndustry}
              onChange={(e) => setCompIndustry(e.target.value)}
              placeholder="Ocean Technology"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="crm-comp-stage" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Pipeline Stage
            </label>
            <select
              id="crm-comp-stage"
              value={compStage}
              onChange={(e) => setCompStage(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="Lead">Lead</option>
              <option value="Qualified">Qualified</option>
              <option value="Proposal">Proposal</option>
              <option value="Active Customer">Active Customer</option>
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label htmlFor="crm-comp-val" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Est. Value ($)
              </label>
              <input
                id="crm-comp-val"
                type="number"
                value={compValue}
                onChange={(e) => setCompValue(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg self-end cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Companies Directory */}
        <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter customers or pipeline..."
                aria-label="Filter customers"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredCompanies.map((c) => {
              const selected = activeCompany?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectCompany(c.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-sky-50/80 dark:bg-sky-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-sm text-slate-900 dark:text-slate-100">
                      {c.name}
                    </span>
                    <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                      {formatCurrency(c.annualValueCents)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {c.pipelineStage} · {c.industry}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Single-Screen Customer 360 Workspace */}
        <section className="lg:col-span-8 space-y-5">
          {activeCompany ? (
            <>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    <div className="flex items-baseline gap-3">
                      <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                        {activeCompany.name}
                      </h2>
                      <span className="text-xs font-medium text-sky-700 dark:text-sky-400">
                        {activeCompany.pipelineStage}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {activeCompany.industry}
                      {activeCompany.billingAddress ? ` · ${activeCompany.billingAddress}` : ''}
                    </p>
                    {activeCompany.notes && (
                      <p className="text-sm text-slate-700 dark:text-slate-300 mt-3">
                        {activeCompany.notes}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowNewContact((v) => !v)}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add Contact
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewQuote((v) => !v)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New Quote
                    </button>
                  </div>
                </div>

                {/* Contacts Strip */}
                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <h3 className="text-xs font-medium text-slate-500 mb-3">Contacts</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                    {companyContacts.map((ct) => (
                      <div key={ct.id} className="text-xs">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {ct.fullName}
                          {ct.isPrimary ? ' · Primary' : ''}
                        </p>
                        <p className="text-slate-500">{ct.title}</p>
                        <p className="text-slate-600 dark:text-slate-400 mt-0.5 font-mono">{ct.email}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {showNewContact && (
                  <form onSubmit={handleCreateContact} className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      required
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Full Name"
                      className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                    />
                    <input
                      type="text"
                      value={contactTitle}
                      onChange={(e) => setContactTitle(e.target.value)}
                      placeholder="Role / Title"
                      className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                    />
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="Email"
                      className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                    >
                      Save Contact
                    </button>
                  </form>
                )}

                {showNewQuote && (
                  <form onSubmit={handleCreateQuote} className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      required
                      value={quoteTitle}
                      onChange={(e) => setQuoteTitle(e.target.value)}
                      placeholder="Quote scope title"
                      className="sm:col-span-2 px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                    />
                    <input
                      type="number"
                      value={quoteAmount}
                      onChange={(e) => setQuoteAmount(e.target.value)}
                      placeholder="Amount ($)"
                      className="px-3 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                    />
                    <div className="flex gap-2">
                      <select
                        value={quoteProjectId}
                        onChange={(e) => setQuoteProjectId(e.target.value)}
                        aria-label="Linked project"
                        className="flex-1 px-2 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
                      >
                        <option value="">No project</option>
                        {companyProjects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                      >
                        Create
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Connected Projects, Quotes, Drawings, Invoices */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                    Projects ({companyProjects.length})
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {companyProjects.map((p) => (
                      <div key={p.id} className="py-2 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => onOpenProject(p.id)}
                          className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 text-left cursor-pointer"
                        >
                          <span className="font-mono text-slate-500 mr-1.5">{p.code}</span>
                          {p.name}
                        </button>
                        <span className="text-slate-500 shrink-0">{p.status}</span>
                      </div>
                    ))}
                    {companyProjects.length === 0 && <p className="text-slate-500 py-2">No projects yet.</p>}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                    Quotes & Invoices ({companyQuotes.length + companyInvoices.length})
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {companyQuotes.map((q) => (
                      <div key={q.id} className="py-2 flex items-center justify-between">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">{q.quoteNumber} · {q.title}</p>
                          <p className="text-slate-500">Quote · {q.status}</p>
                        </div>
                        <span className="font-mono tabular-nums">{formatCurrency(q.amountCents)}</span>
                      </div>
                    ))}
                    {companyInvoices.map((inv) => (
                      <div key={inv.id} className="py-2 flex items-center justify-between">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</p>
                          <p className="text-slate-500">Invoice · {inv.status}</p>
                        </div>
                        <span className="font-mono tabular-nums">{formatCurrency(inv.amountCents)}</span>
                      </div>
                    ))}
                    {companyQuotes.length === 0 && companyInvoices.length === 0 && (
                      <p className="text-slate-500 py-2">No quotes or invoices issued yet.</p>
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 md:col-span-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                    Drawings & Engineering Files ({companyDocs.length})
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {companyDocs.map((d) => (
                      <div key={d.id} className="py-2 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(d.id)}
                          className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 text-left cursor-pointer"
                        >
                          <span className="font-mono text-slate-500 mr-2">{d.docNumber}</span>
                          {d.title}
                        </button>
                        <span className="font-mono text-slate-500">
                          Rev {d.currentRevision} · {d.releaseState}
                        </span>
                      </div>
                    ))}
                    {companyDocs.length === 0 && (
                      <p className="text-slate-500 py-2">No engineering documents linked to this customer.</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Communication History + Inline Logger */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Communication History
                </h3>

                <form onSubmit={handleLogInteraction} className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={channel}
                      onChange={(e) => setChannel(e.target.value as 'Note' | 'Email' | 'Meeting' | 'Call')}
                      aria-label="Interaction channel"
                      className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="Note">Note</option>
                      <option value="Email">Email</option>
                      <option value="Meeting">Meeting</option>
                      <option value="Call">Call</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Subject or summary..."
                      aria-label="Interaction subject"
                      className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                    >
                      Log Entry
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Details, action items, or engineering commitments..."
                    aria-label="Interaction details"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </form>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {companyInteractions.map((item) => {
                    const ChannelIcon =
                      item.channel === 'Email' ? Mail : item.channel === 'Call' ? Phone : MessageSquare;
                    return (
                      <div key={item.id} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                            <ChannelIcon className="w-3.5 h-3.5 text-slate-400" />
                            {item.channel} · {item.createdBy}
                          </span>
                          <span className="font-mono">{new Date(item.occurredAt).toLocaleDateString()}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1">
                          {item.subject}
                        </p>
                        {item.body && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                            {item.body}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {companyInteractions.length === 0 && (
                    <p className="text-xs text-slate-500 py-2">No communication entries logged yet.</p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
              Select a customer from the left or create your first company.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
