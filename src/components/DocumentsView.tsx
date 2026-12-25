import React, { useMemo, useState } from 'react';
import { FileCheck2, FileText, GitCommitHorizontal, Plus, Search, Upload } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  DocumentType,
  EngineeringDocument,
  ReleaseState,
  WorkspaceSnapshot,
} from '../shared/types.ts';

interface DocumentsViewProps {
  workspace: WorkspaceSnapshot;
  selectedDocId: string | null;
  onSelectDoc: (id: string | null) => void;
  onRefresh: () => Promise<void>;
  onOpenProject: (projectId: string) => void;
}

const DOC_TYPES: Array<'All' | DocumentType> = [
  'All',
  'CAD',
  'Drawing',
  'PDF',
  'Specification',
  'Test Report',
  'Photo',
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  workspace,
  selectedDocId,
  onSelectDoc,
  onRefresh,
  onOpenProject,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | DocumentType>('All');
  const [showNewDoc, setShowNewDoc] = useState(false);

  // New document state
  const [docNumber, setDocNumber] = useState('');
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<DocumentType>('Drawing');
  const [projectId, setProjectId] = useState(workspace.projects[0]?.id ?? '');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [changeNote, setChangeNote] = useState('Initial engineering draft');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Add revision state
  const [showRevForm, setShowRevForm] = useState(false);
  const [revNote, setRevNote] = useState('');
  const [revFile, setRevFile] = useState<File | null>(null);
  const [docError, setDocError] = useState<string | null>(null);

  const projectById = useMemo(
    () => new Map(workspace.projects.map((p) => [p.id, p])),
    [workspace.projects],
  );

  const filteredDocs = useMemo(() => {
    return workspace.documents.filter((doc) => {
      if (typeFilter !== 'All' && doc.docType !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          doc.title.toLowerCase().includes(q) ||
          doc.docNumber.toLowerCase().includes(q) ||
          doc.tags.some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [workspace.documents, typeFilter, search]);

  const activeDoc: EngineeringDocument | null =
    workspace.documents.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? null;

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    setDocError(null);
    try {
      const fileBase64 = selectedFile ? await fileToBase64(selectedFile) : undefined;
      const linkedProj = projectId ? projectById.get(projectId) : null;
      await api.createDocument({
        docNumber: docNumber.trim() || undefined,
        title: title.trim(),
        docType,
        projectId: projectId || null,
        companyId: linkedProj?.companyId ?? null,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        description: description.trim(),
        fileName: selectedFile?.name || `${title.trim().replace(/\s+/g, '_')}_RevA.pdf`,
        mimeType: selectedFile?.type || 'application/pdf',
        fileBase64,
        changeNote: changeNote.trim(),
      });
      setDocNumber('');
      setTitle('');
      setDescription('');
      setTagsText('');
      setSelectedFile(null);
      setShowNewDoc(false);
      await onRefresh();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to register document.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc) return;
    setSubmitting(true);
    setDocError(null);
    try {
      const fileBase64 = revFile ? await fileToBase64(revFile) : undefined;
      await api.addDocumentRevision(activeDoc.id, {
        fileName: revFile?.name || `${activeDoc.docNumber}_RevNext.step`,
        mimeType: revFile?.type || 'application/octet-stream',
        fileBase64,
        changeNote: revNote.trim() || 'Updated engineering revision',
      });
      setRevNote('');
      setRevFile(null);
      setShowRevForm(false);
      await onRefresh();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to upload revision.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStateChange = async (docId: string, releaseState: ReleaseState) => {
    setDocError(null);
    try {
      await api.updateDocumentReleaseState(docId, releaseState);
      await onRefresh();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to update release state.');
    }
  };

  const latestRevision = activeDoc?.revisions[0] ?? null;
  const hasImagePreview = Boolean(
    latestRevision?.previewUrl &&
      (latestRevision.mimeType.startsWith('image/') ||
        latestRevision.previewUrl.endsWith('.jpg') ||
        latestRevision.previewUrl.endsWith('.png')),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Engineering Document Control
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Revision-controlled CAD assemblies, drawings, specs, and test reports stored independently from the database with SHA-256 deduplication.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewDoc((v) => !v)}
          className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Register Document
        </button>
      </div>

      {docError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{docError}</span>
          <button
            type="button"
            onClick={() => setDocError(null)}
            className="text-red-600 dark:text-red-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {showNewDoc && (
        <form
          onSubmit={handleCreateDocument}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Register Controlled Document (Rev A)
            </h2>
            <button
              type="button"
              onClick={() => setShowNewDoc(false)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label htmlFor="doc-num-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Document Number
              </label>
              <input
                id="doc-num-input"
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="Auto (e.g., DWG-SK101-012)"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="doc-title-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Document Title
              </label>
              <input
                id="doc-title-input"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., 4000m Titanium Endcap Machining Drawing"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="doc-type-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Document Type
              </label>
              <select
                id="doc-type-select"
                value={docType}
                onChange={(e) => setDocType(e.target.value as DocumentType)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="CAD">CAD</option>
                <option value="Drawing">Drawing</option>
                <option value="PDF">PDF</option>
                <option value="Specification">Specification</option>
                <option value="Test Report">Test Report</option>
                <option value="Photo">Photo</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="doc-proj-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Linked Project
              </label>
              <select
                id="doc-proj-select"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">General / Unassigned</option>
                {workspace.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="doc-tags-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tags (comma separated)
              </label>
              <input
                id="doc-tags-input"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="Titanium, 4000m, O-Ring"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="doc-file-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                File Upload (STEP, PDF, PNG, JPG)
              </label>
              <input
                id="doc-file-input"
                type="file"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Engineering description..."
              aria-label="Document description"
              className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="Initial revision note"
                aria-label="Initial revision note"
                className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Save Rev A'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          {DOC_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                typeFilter === t
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search doc number, title, tag..."
            aria-label="Search engineering documents"
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
      </div>

      {/* Master-Detail Document Control Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredDocs.map((doc) => {
            const selected = activeDoc?.id === doc.id;
            const proj = doc.projectId ? projectById.get(doc.projectId) : null;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSelectDoc(doc.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-sky-50/80 dark:bg-sky-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-sky-700 dark:text-sky-400 font-medium">
                    {doc.docNumber} · Rev {doc.currentRevision}
                  </span>
                  <span
                    className={`font-medium ${
                      doc.releaseState === 'Released'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : doc.releaseState === 'In Review'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500'
                    }`}
                  >
                    {doc.releaseState}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1">
                  {doc.title}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {doc.docType}
                  {proj ? ` · ${proj.code}` : ''}
                  {doc.tags.length > 0 ? ` · ${doc.tags.slice(0, 3).join(', ')}` : ''}
                </p>
              </button>
            );
          })}
          {filteredDocs.length === 0 && (
            <p className="p-8 text-center text-sm text-slate-500">No documents match your filter.</p>
          )}
        </section>

        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          {activeDoc ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-sky-700 dark:text-sky-400 font-medium">
                    {activeDoc.docNumber} · Rev {activeDoc.currentRevision} · {activeDoc.docType}
                  </p>
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                    {activeDoc.title}
                  </h2>
                  {activeDoc.projectId && projectById.get(activeDoc.projectId) && (
                    <button
                      type="button"
                      onClick={() => onOpenProject(activeDoc.projectId!)}
                      className="text-xs text-sky-700 dark:text-sky-400 hover:underline mt-1 cursor-pointer"
                    >
                      Project: {projectById.get(activeDoc.projectId)!.code} —{' '}
                      {projectById.get(activeDoc.projectId)!.name}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label htmlFor="doc-release-select" className="sr-only">
                    Release state
                  </label>
                  <select
                    id="doc-release-select"
                    value={activeDoc.releaseState}
                    onChange={(e) => handleStateChange(activeDoc.id, e.target.value as ReleaseState)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="Draft">Draft</option>
                    <option value="In Review">In Review</option>
                    <option value="Released">Released</option>
                    <option value="Obsolete">Obsolete</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowRevForm((v) => !v)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    New Revision
                  </button>
                </div>
              </div>

              {activeDoc.description && (
                <p className="text-sm text-slate-700 dark:text-slate-300">{activeDoc.description}</p>
              )}

              {/* Visual Preview or Engineering Artifact Header */}
              {hasImagePreview && latestRevision?.previewUrl ? (
                <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                  <img
                    src={latestRevision.previewUrl}
                    alt={activeDoc.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-64 object-cover"
                  />
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-5 h-5 text-sky-700 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {latestRevision?.fileName}
                      </p>
                      <p className="text-xs font-mono text-slate-500 truncate">
                        SHA-256: {latestRevision?.sha256Checksum.slice(0, 20)}...
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-500 shrink-0">
                    {latestRevision ? `${Math.round(latestRevision.fileSizeBytes / 1024)} KB` : ''}
                  </span>
                </div>
              )}

              {showRevForm && (
                <form
                  onSubmit={handleAddRevision}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Upload Next Revision (Auto-increments revision letter)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={revNote}
                      onChange={(e) => setRevNote(e.target.value)}
                      placeholder="Change note (e.g., Updated O-ring groove depth)"
                      aria-label="Revision change note"
                      className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <input
                      type="file"
                      onChange={(e) => setRevFile(e.target.files?.[0] ?? null)}
                      aria-label="Revision file"
                      className="text-xs text-slate-600 dark:text-slate-400"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRevForm(false)}
                      className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {submitting ? 'Uploading...' : 'Commit Revision'}
                    </button>
                  </div>
                </form>
              )}

              {/* Revision History */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3 flex items-center gap-2">
                  <GitCommitHorizontal className="w-4 h-4 text-slate-400" />
                  Revision History ({activeDoc.revisions.length})
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeDoc.revisions.map((rev) => (
                    <div key={rev.id} className="py-3 first:pt-0 last:pb-0 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          Rev {rev.revisionCode} · {rev.fileName}
                        </span>
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                          {rev.releaseState === 'Released' && <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />}
                          {rev.releaseState}
                        </span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 mt-1">{rev.changeNote}</p>
                      <p className="text-slate-500 font-mono mt-1">
                        Uploaded by {rev.uploadedBy} · {new Date(rev.createdAt).toLocaleDateString()} · SHA256{' '}
                        {rev.sha256Checksum.slice(0, 12)}
                        {rev.approvedBy ? ` · Approved by ${rev.approvedBy}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500 py-10 text-center">
              Select a document to inspect revisions and release state.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
