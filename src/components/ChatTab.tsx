import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  FileText,
  Globe,
  KeyRound,
  MessageSquare,
  Paperclip,
  Pencil,
  Plug,
  Plus,
  RotateCw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ContextOptimizationNotice,
  ContextOverflowAlert,
  Conversation,
  ModelCatalogEntry,
  ResearchCitation,
  ResearchUserMode,
  StoredDocumentItem,
  UploadedAttachment,
  WorkspaceFile,
} from '../types';
import {
  FileDetailsModal,
  FormatCatalogModal,
  formatBytes,
  getValidationMeta,
} from './FileInspectorModal';
import { extractCodeBlocks, MarkdownView } from './MarkdownView';
import { apiFetch, readJsonResponse } from '../utils/http';

function isSafeExternalUrl(raw: string): boolean {
  return /^https?:\/\//i.test(String(raw || '').trim());
}

interface ChatTabProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  availableProviders: string[];
  selectedProvider: string;
  activeProviderModel?: string;
  onSelectProvider: (name: string) => void;
  onSelectConversation: (id: string) => void;
  onCreateConversation: () => void;
  onRenameConversation: () => void;
  onDeleteConversation: () => void;
  onSendMessage: (
    text: string,
    onStreamUpdate: (info: {
      provider: string;
      model: string;
      text: string;
      researchStatus?: string;
      citations?: ResearchCitation[];
    }) => void,
    attachments?: UploadedAttachment[]
  ) => Promise<boolean>;
  onStopGeneration: () => void;
  workspaceFiles: WorkspaceFile[];
  activeProjectPath: string;
  draftInput: string;
  setDraftInput: React.Dispatch<React.SetStateAction<string>>;
  onShowAlert: (title: string, message: string) => Promise<void>;
  onSelectItem: (
    title: string,
    message: string,
    options: string[]
  ) => Promise<string | null>;
  onStatusMessage: (msg: string) => void;
  onOpenProviders: () => void;
  onOpenKeySwitch: (providerName: string) => void;
  busy: boolean;
  // Minato 3.0+ enhancements
  modelOverride?: string;
  onChangeModelOverride?: (model: string) => void;
  modelCatalog?: ModelCatalogEntry[];
  useProjectMemory?: boolean;
  onToggleProjectMemory?: (val: boolean) => void;
  researchMode?: ResearchUserMode;
  onChangeResearchMode?: (mode: ResearchUserMode) => void;
  useKnowledgeRag?: boolean;
  onToggleKnowledgeRag?: (val: boolean) => void;
  onUpdateConversationInstructions?: (
    conversationId: string,
    instructions: string
  ) => void;
  onRegenerateLast?: (
    onStreamUpdate: (info: {
      provider: string;
      model: string;
      text: string;
      researchStatus?: string;
      citations?: ResearchCitation[];
    }) => void
  ) => Promise<boolean>;
  libraryDocuments?: StoredDocumentItem[];
  selectedDocIds?: string[];
  onToggleDocId?: (docId: string) => void;
  contextNotice?: ContextOptimizationNotice | null;
  contextOverflow?: ContextOverflowAlert | null;
  onRetryReducedContext?: (
    onStreamUpdate: (info: {
      provider: string;
      model: string;
      text: string;
      researchStatus?: string;
      citations?: ResearchCitation[];
    }) => void
  ) => Promise<boolean>;
  onDismissContextOverflow?: () => void;
}

export function ChatTab({
  conversations,
  activeConversationId,
  messages,
  availableProviders,
  selectedProvider,
  activeProviderModel = '',
  onSelectProvider,
  onSelectConversation,
  onCreateConversation,
  onRenameConversation,
  onDeleteConversation,
  onSendMessage,
  onStopGeneration,
  workspaceFiles,
  activeProjectPath,
  draftInput,
  setDraftInput,
  onShowAlert,
  onSelectItem,
  onStatusMessage,
  onOpenProviders,
  onOpenKeySwitch,
  busy,
  modelOverride = '',
  onChangeModelOverride,
  modelCatalog = [],
  useProjectMemory = true,
  onToggleProjectMemory,
  researchMode = 'auto',
  onChangeResearchMode,
  useKnowledgeRag = true,
  onToggleKnowledgeRag,
  onUpdateConversationInstructions,
  onRegenerateLast,
  libraryDocuments = [],
  selectedDocIds = [],
  onToggleDocId,
  contextNotice = null,
  contextOverflow = null,
  onRetryReducedContext,
  onDismissContextOverflow,
}: ChatTabProps) {
  const [streamingInfo, setStreamingInfo] = useState<{
    provider: string;
    model: string;
    text: string;
    researchStatus?: string;
    citations?: ResearchCitation[];
  } | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<
    UploadedAttachment[]
  >([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [inspectingFile, setInspectingFile] =
    useState<UploadedAttachment | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [showInstructionsBar, setShowInstructionsBar] = useState(false);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [expandedCitationsByMsg, setExpandedCitationsByMsg] = useState<
    Record<string, boolean>
  >({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeConv = conversations.find((c) => c.id === activeConversationId);

  let lastCodeBlock = '';
  for (const m of messages) {
    if (m.role === 'assistant') {
      const blocks = extractCodeBlocks(m.content);
      if (blocks.length > 0) {
        lastCodeBlock = blocks[blocks.length - 1].code;
      }
    }
  }

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingInfo]);

  useEffect(() => {
    if (!busy) {
      setStreamingInfo(null);
    }
  }, [busy]);

  const uploadAndAnalyzeFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploading(true);
    onStatusMessage(`Reconociendo y validando ${files.length} archivo(s)...`);
    try {
      const formData = new FormData();
      for (const file of files.slice(0, 10)) {
        formData.append('files', file);
      }
      const res = await apiFetch('/api/files/analyze', {
        method: 'POST',
        body: formData,
      });
      const data = await readJsonResponse<{ files?: UploadedAttachment[] }>(
        res,
        'No se pudieron analizar los archivos.'
      );
      const analyzed: UploadedAttachment[] = data.files || [];
      setPendingAttachments((prev) => [...prev, ...analyzed]);
      onStatusMessage(
        `${analyzed.length} archivo(s) reconocido(s) y listo(s) para analizar`
      );
      textareaRef.current?.focus();
    } catch (err: unknown) {
      await onShowAlert(
        'Error al analizar archivo',
        err instanceof Error ? err.message : String(err)
      );
      onStatusMessage('Error al analizar archivo');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleAttachWorkspaceFile = async () => {
    if (!activeProjectPath) {
      await onShowAlert('Minato AI', 'Autoriza primero una carpeta en Workspace.');
      return;
    }
    if (workspaceFiles.length === 0) {
      await onShowAlert('Minato AI', 'No se encontraron archivos en el proyecto.');
      return;
    }
    const chosen = await onSelectItem(
      'Adjuntar archivo del proyecto',
      'Selecciona un archivo para @:',
      workspaceFiles.slice(0, 300).map((f) => f.path)
    );
    if (chosen) {
      setDraftInput(
        (prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${chosen} `
      );
      textareaRef.current?.focus();
    }
  };

  const handleCopyLastCode = async () => {
    if (!lastCodeBlock) return;
    try {
      await navigator.clipboard.writeText(lastCodeBlock);
      onStatusMessage('Último bloque de código copiado al portapapeles.');
    } catch {
      await onShowAlert('Minato AI', 'No se pudo copiar al portapapeles.');
    }
  };

  const handleExportMarkdown = () => {
    if (messages.length === 0) return;
    const title = activeConv?.title || 'conversacion-minato';
    const md = [
      `# ${title}`,
      '',
      ...messages.map(
        (m) =>
          `## ${m.role === 'user' ? 'Usuario' : `Minato AI (${m.provider || 'IA'}${m.model ? ` / ${m.model}` : ''})`}\n\n${m.content}\n`
      ),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'chat'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onStatusMessage('Conversación exportada en Markdown');
  };

  const handleRegenerateClick = async () => {
    if (!onRegenerateLast || busy || messages.length === 0) return;
    const effectiveProvider = availableProviders.includes(selectedProvider)
      ? selectedProvider
      : availableProviders[0] || '';
    setStreamingInfo({
      provider: effectiveProvider,
      model: modelOverride || activeProviderModel,
      text: '',
    });
    await onRegenerateLast((info) => setStreamingInfo(info));
  };

  const providerModels = modelCatalog.filter(
    (m) =>
      m.providerName === selectedProvider &&
      !m.capabilities.includes('image_generation')
  );

  const handleSend = async () => {
    const trimmed = draftInput.trim();
    if (
      (!trimmed &&
        pendingAttachments.length === 0 &&
        selectedDocIds.length === 0) ||
      busy ||
      uploading
    ) {
      return;
    }
    if (availableProviders.length === 0) {
      await onShowAlert(
        'Minato AI',
        'No hay proveedores disponibles.\n\nConfigura una API Key y activa al menos un proveedor en la sección Proveedores.'
      );
      return;
    }
    const effectiveProvider = availableProviders.includes(selectedProvider)
      ? selectedProvider
      : availableProviders[0] || '';
    const attachmentsToSend = [...pendingAttachments];
    setDraftInput('');
    setPendingAttachments([]);
    setStreamingInfo({
      provider: effectiveProvider,
      model: activeProviderModel,
      text: '',
    });
    try {
      const sent = await onSendMessage(
        trimmed,
        (info) => setStreamingInfo(info),
        attachmentsToSend
      );
      if (!sent) {
        setDraftInput((prev) => prev || trimmed);
        setPendingAttachments((prev) =>
          prev.length > 0 ? prev : attachmentsToSend
        );
      }
    } catch {
      setDraftInput((prev) => prev || trimmed);
      setPendingAttachments((prev) =>
        prev.length > 0 ? prev : attachmentsToSend
      );
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (busy || uploading) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await uploadAndAnalyzeFiles(e.dataTransfer.files);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      await uploadAndAnalyzeFiles(items);
    }
  };

  const isEmpty = messages.length === 0 && !streamingInfo;

  return (
    <div className="flex h-full min-h-0">
      {/* Conversations Column */}
      <aside className="surface-panel flex w-72 shrink-0 flex-col border-r">
        <div className="flex min-h-12 items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5">
          <span className="text-[12.5px] font-semibold text-slate-300">
            Conversaciones
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onCreateConversation}
            title="Nueva conversación"
            className="btn-base btn-ghost px-2 py-1 text-[12px] text-sky-400 hover:text-sky-300"
          >
            <Plus size={14} />
            Nueva
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
          {conversations.map((conv) => {
            const active = conv.id === activeConversationId;
            return (
              <button
                key={conv.id}
                type="button"
                disabled={busy}
                onClick={() => onSelectConversation(conv.id)}
                className={`group flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-[13px] transition-colors ${
                  active
                    ? 'bg-indigo-500/15 font-medium text-slate-100'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <MessageSquare
                    size={13}
                    className={
                      active
                        ? 'shrink-0 text-indigo-400'
                        : 'shrink-0 text-slate-500'
                    }
                  />
                  <span className="truncate">{conv.title}</span>
                </span>
                <span className="tabular-nums shrink-0 text-[11px] text-slate-500">
                  {conv.message_count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-hairline)] p-3">
          <button
            type="button"
            disabled={busy || !activeConversationId}
            onClick={onRenameConversation}
            className="btn-base min-w-0 justify-center px-2.5 py-1.5 text-[12px]"
          >
            <Pencil size={12} className="shrink-0" />
            <span className="truncate">Renombrar</span>
          </button>
          <button
            type="button"
            disabled={busy || !activeConversationId}
            onClick={onDeleteConversation}
            className="btn-base btn-danger min-w-0 justify-center px-2.5 py-1.5 text-[12px]"
          >
            <Trash2 size={12} className="shrink-0" />
            <span className="truncate">Eliminar</span>
          </button>
        </div>
      </aside>

      {/* Main Chat Canvas (with universal drag-and-drop) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragOver) setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setDragOver(false);
        }}
        onDrop={handleDrop}
        className="surface-canvas relative flex min-w-0 flex-1 flex-col"
      >
        {dragOver && (
          <div className="glass pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-sky-400/70">
            <Paperclip size={26} className="mb-2 text-sky-400" />
            <p className="text-[14px] font-semibold text-slate-100">
              Suelta cualquier archivo aquí
            </p>
            <p className="mt-1 text-[12.5px] text-slate-400">
              Minato Studio identificará su firma binaria, validará su integridad y extraerá su contenido
            </p>
          </div>
        )}

        {/* Hidden universal file input (accepts any file type) */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) {
              uploadAndAnalyzeFiles(e.target.files);
            }
          }}
        />

        {/* Toolbar */}
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-2.5">
          <h2 className="truncate text-[13.5px] font-semibold text-slate-100">
            {activeConv?.title || 'Conversación'}
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCatalogOpen(true)}
              className="btn-base py-1.5 text-[12px]"
              title="Explorar base de datos de formatos soportados"
            >
              <Database size={13} />
              Formatos
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleAttachWorkspaceFile}
              className="btn-base py-1.5 text-[12px]"
            >
              <FilePlus2 size={13} />
              @archivo
            </button>
            <button
              type="button"
              onClick={() => setShowInstructionsBar((v) => !v)}
              className={`btn-base py-1.5 text-[12px] ${
                activeConv?.customInstructions ? 'text-sky-300' : ''
              }`}
              title="Instrucciones del sistema para esta conversación"
            >
              <SlidersHorizontal size={13} />
              Sistema
            </button>
            {onToggleProjectMemory && (
              <button
                type="button"
                onClick={() => onToggleProjectMemory(!useProjectMemory)}
                className={`btn-base py-1.5 text-[12px] ${
                  useProjectMemory ? 'text-emerald-300' : 'text-slate-400'
                }`}
                title="Inyectar memoria compartida y del proyecto"
              >
                <Brain size={13} />
                Memoria
              </button>
            )}
            {onToggleKnowledgeRag && (
              <button
                type="button"
                onClick={() => onToggleKnowledgeRag(!useKnowledgeRag)}
                className={`btn-base py-1.5 text-[12px] ${
                  useKnowledgeRag ? 'text-cyan-300' : 'text-slate-400'
                }`}
                title="Consultar base de conocimiento RAG (documentos y fuentes indexadas)"
              >
                <BookOpen size={13} />
                Base RAG
              </button>
            )}
            {onChangeResearchMode && (
              <select
                value={researchMode}
                disabled={busy}
                onChange={(e) =>
                  onChangeResearchMode(e.target.value as ResearchUserMode)
                }
                aria-label="Modo de investigación"
                title="Investigación externa proporcional en Internet y repositorios"
                className="field-input py-1.5 text-[12px]"
              >
                <option value="auto">Investigación: Auto</option>
                <option value="off">Normal (sin web)</option>
                <option value="web">Web rápida</option>
                <option value="deep">Profunda</option>
                <option value="repos">Repos / Paquetes</option>
              </select>
            )}
            {onRegenerateLast && (
              <button
                type="button"
                disabled={busy || messages.length === 0}
                onClick={handleRegenerateClick}
                className="btn-base py-1.5 text-[12px]"
                title="Regenerar última respuesta"
              >
                <RotateCw size={13} />
                Regenerar
              </button>
            )}
            <button
              type="button"
              disabled={messages.length === 0}
              onClick={handleExportMarkdown}
              className="btn-base py-1.5 text-[12px]"
              title="Exportar conversación a Markdown"
            >
              <Download size={13} />
              Exportar
            </button>
            <button
              type="button"
              disabled={!lastCodeBlock}
              onClick={handleCopyLastCode}
              className="btn-base py-1.5 text-[12px]"
            >
              <Copy size={13} />
              Copiar código
            </button>
            <select
              value={
                availableProviders.includes(selectedProvider)
                  ? selectedProvider
                  : availableProviders[0] || ''
              }
              onChange={(e) => {
                const nextProv = e.target.value;
                if (onChangeModelOverride) onChangeModelOverride('');
                if (busy) {
                  setStreamingInfo({
                    provider: nextProv,
                    model: '',
                    text: '',
                  });
                }
                onSelectProvider(nextProv);
              }}
              aria-label="Proveedor de IA"
              title="Cambiar proveedor manteniendo el historial actual de la conversación"
              className="field-input py-1.5 text-[12px]"
            >
              {availableProviders.length === 0 ? (
                <option value="">Sin proveedores activos</option>
              ) : (
                availableProviders.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))
              )}
            </select>
            {onChangeModelOverride && providerModels.length > 0 ? (
              <select
                value={modelOverride}
                disabled={busy}
                onChange={(e) => onChangeModelOverride(e.target.value)}
                aria-label="Modelo rápido"
                className="field-input hidden max-w-[190px] py-1.5 font-mono text-[11.5px] lg:inline-block"
              >
                <option value="">
                  Por defecto ({activeProviderModel || 'auto'})
                </option>
                {providerModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </select>
            ) : (
              activeProviderModel && (
                <span
                  className="hidden max-w-[200px] truncate rounded-md border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 py-1 font-mono text-[11.5px] text-slate-300 lg:inline-block"
                  title={`Modelo activo: ${activeProviderModel}`}
                >
                  {activeProviderModel}
                </span>
              )
            )}
            {availableProviders.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onOpenKeySwitch(
                    (availableProviders.includes(selectedProvider)
                      ? selectedProvider
                      : availableProviders[0]) || ''
                  )
                }
                title="Cambiar o rotar la API Key de este proveedor"
                className="btn-base py-1.5 text-[12px] text-sky-300"
              >
                <KeyRound size={13} />
                Cambiar clave
              </button>
            )}
          </div>
        </div>

        {showInstructionsBar && activeConv && onUpdateConversationInstructions && (
          <div className="surface-panel border-b px-6 py-3">
            <div className="mx-auto max-w-3xl space-y-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-sky-300">
                  Instrucciones del sistema para &quot;{activeConv.title}&quot;
                </span>
                <button
                  type="button"
                  onClick={() => setShowInstructionsBar(false)}
                  className="text-slate-400 hover:text-slate-200"
                >
                  Ocultar
                </button>
              </div>
              <textarea
                rows={2}
                value={activeConv.customInstructions || ''}
                onChange={(e) =>
                  onUpdateConversationInstructions(activeConv.id, e.target.value)
                }
                placeholder="Ej. Responde siempre con TypeScript estricto, explica primero los riesgos y evita dependencias innecesarias..."
                className="field-input w-full resize-none text-[12.5px]"
              />
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <div
            className={`mx-auto max-w-3xl ${
              isEmpty ? 'flex h-full flex-col items-center justify-center' : ''
            }`}
          >
            {isEmpty ? (
              <div className="max-w-lg text-center">
                <img
                  src="/assets/aistudio/imagen_ccb7a2c3.png"
                  alt="Minato AI"
                  className="mx-auto mb-4 h-12 w-12 rounded-xl border border-[var(--border-hairline)] object-cover shadow-lg shadow-sky-500/15"
                />
                <h3 className="brand-gradient text-[17px] font-bold tracking-tight">
                  Conversa con Minato AI
                </h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-slate-400">
                  Sube o arrastra prácticamente cualquier archivo (PDF, Word, Excel, ZIP, SQLite, imágenes, audio, vídeo, código, GGUF, STL o sin extensión) o referencia archivos del proyecto con{' '}
                  <code className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[12px] text-sky-300">
                    @ruta/archivo
                  </code>
                  .
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-base text-[12.5px]"
                  >
                    <Paperclip size={13} />
                    Subir archivo(s)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogOpen(true)}
                    className="btn-base text-[12.5px]"
                  >
                    <Database size={13} />
                    Ver catálogo de formatos
                  </button>
                  {availableProviders.length === 0 && (
                    <button
                      type="button"
                      onClick={onOpenProviders}
                      className="btn-base text-[12.5px] text-sky-300"
                    >
                      <Plug size={13} />
                      Configurar proveedor
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {messages.map((msg) => (
                  <article key={msg.id} className="py-5 first:pt-0">
                    <div className="mb-2 flex items-center gap-2 text-[12px]">
                      <span
                        className={`font-semibold ${
                          msg.role === 'user'
                            ? 'text-sky-400'
                            : 'text-indigo-400'
                        }`}
                      >
                        {msg.role === 'user' ? 'Tú' : 'Minato AI'}
                      </span>
                      {msg.role === 'assistant' &&
                        (msg.provider || msg.model) && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-[11.5px] text-slate-400">
                              {msg.provider}
                              {msg.model ? ` / ${msg.model}` : ''}
                            </span>
                          </>
                        )}
                    </div>

                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-3 space-y-1.5">
                        {msg.attachments.map((att) => {
                          const val = getValidationMeta(att.validationStatus);
                          return (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => setInspectingFile(att)}
                              className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors hover:border-sky-500/40"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <FileCheck2
                                  size={14}
                                  className="shrink-0 text-sky-400"
                                />
                                <div className="min-w-0">
                                  <div className="truncate font-mono text-[12.5px] font-medium text-slate-200">
                                    {att.filename}
                                  </div>
                                  <div className="tabular-nums truncate text-[11.5px] text-slate-400">
                                    {att.formatName} · {att.categoryName} ·{' '}
                                    {formatBytes(att.size)} ·{' '}
                                    <span className={val.colorClass}>
                                      {val.label}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <span className="shrink-0 text-[11.5px] text-sky-400">
                                Inspeccionar
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {msg.role === 'assistant' ? (
                      <>
                        <MarkdownView content={msg.content} />
                        {((msg.citations && msg.citations.length > 0) ||
                          (msg.contradictions && msg.contradictions.length > 0) ||
                          (msg.staleWarnings && msg.staleWarnings.length > 0)) && (
                          <div className="mt-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[12px]">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCitationsByMsg((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="flex w-full items-center justify-between gap-2 text-left font-medium text-sky-300 hover:text-sky-200"
                            >
                              <span className="flex items-center gap-1.5">
                                <Globe size={13} />
                                Fuentes y Verificación (
                                {msg.citations?.length || 0}
                                {msg.researchPlan ? ` · ${msg.researchPlan}` : ''})
                              </span>
                              {expandedCitationsByMsg[msg.id] ? (
                                <ChevronUp size={14} />
                              ) : (
                                <ChevronDown size={14} />
                              )}
                            </button>

                            {expandedCitationsByMsg[msg.id] && (
                              <div className="mt-2.5 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
                                {msg.contradictions &&
                                  msg.contradictions.length > 0 && (
                                    <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2 text-[11.5px] text-amber-200">
                                      <div className="mb-1 flex items-center gap-1 font-semibold">
                                        <AlertTriangle size={12} />
                                        Contradicciones detectadas entre fuentes:
                                      </div>
                                      {msg.contradictions.map((c, idx) => (
                                        <div key={idx} className="text-amber-100/90">
                                          · {c.topic}: {c.details}
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                {msg.staleWarnings &&
                                  msg.staleWarnings.length > 0 && (
                                    <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-[11.5px] text-amber-300">
                                      {msg.staleWarnings.map((w, idx) => (
                                        <div key={idx}>· {w}</div>
                                      ))}
                                    </div>
                                  )}

                                {msg.citations && msg.citations.length > 0 && (
                                  <ul className="space-y-1.5">
                                    {msg.citations.map((cit, idx) => {
                                      const safeHref = isSafeExternalUrl(cit.url)
                                        ? cit.url
                                        : '';
                                      return (
                                        <li
                                          key={cit.id || `${idx}-${cit.url}`}
                                          className="rounded-md border border-slate-800 bg-slate-950/50 px-2.5 py-2"
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              {safeHref ? (
                                                <a
                                                  href={safeHref}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="inline-flex items-center gap-1 font-medium text-sky-300 hover:underline"
                                                >
                                                  <span className="truncate">
                                                    {cit.title || cit.url}
                                                  </span>
                                                  <ExternalLink
                                                    size={11}
                                                    className="shrink-0"
                                                  />
                                                </a>
                                              ) : (
                                                <span className="font-medium text-slate-200">
                                                  {cit.title || cit.url}
                                                </span>
                                              )}
                                              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-400">
                                                <span>{cit.engine}</span>
                                                {(cit.modifiedAt || cit.publishedAt) && (
                                                  <span>
                                                    fecha:{' '}
                                                    {(
                                                      cit.modifiedAt ||
                                                      cit.publishedAt ||
                                                      ''
                                                    ).slice(0, 10)}
                                                  </span>
                                                )}
                                                {cit.isStale && (
                                                  <span className="text-amber-300">
                                                    {cit.stalenessNote ||
                                                      'Posible fuente antigua'}
                                                  </span>
                                                )}
                                              </div>
                                            </div>
                                          </div>
                                          {cit.snippet && (
                                            <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                                              {cit.snippet}
                                            </p>
                                          )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-slate-200">
                        {msg.content}
                      </p>
                    )}
                  </article>
                ))}

                {streamingInfo && (
                  <article className="py-5">
                    <div className="mb-2 flex items-center gap-2 text-[12px]">
                      <span className="font-semibold text-indigo-400">
                        Minato AI
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11.5px] text-slate-400">
                        {streamingInfo.provider}
                        {streamingInfo.model
                          ? ` / ${streamingInfo.model}`
                          : ''}{' '}
                        · escribiendo...
                      </span>
                    </div>
                    {streamingInfo.researchStatus && (
                      <div className="mb-2 flex items-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[11.5px] text-sky-200">
                        <Globe size={12} className="shrink-0 text-sky-400" />
                        <span className="truncate">
                          {streamingInfo.researchStatus}
                        </span>
                        {streamingInfo.citations &&
                          streamingInfo.citations.length > 0 && (
                            <span className="ml-auto shrink-0 font-mono text-[10.5px] text-sky-300">
                              {streamingInfo.citations.length} fuente(s)
                            </span>
                          )}
                      </div>
                    )}
                    {streamingInfo.text ? (
                      <div>
                        <MarkdownView content={streamingInfo.text} />
                        <span className="streaming-cursor" aria-hidden="true" />
                      </div>
                    ) : (
                      <p className="flex items-center text-[13px] text-slate-400">
                        <span>
                          {streamingInfo.researchStatus ||
                            'Generando respuesta...'}
                        </span>
                        <span className="streaming-cursor" aria-hidden="true" />
                      </p>
                    )}
                  </article>
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Unified Composer with Context Budget Notices & Pending File Attachments */}
        <div className="surface-panel border-t px-6 py-4">
          {contextOverflow && (
            <div className="mx-auto mb-3 flex max-w-3xl flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-100">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 font-semibold text-amber-200">
                  <AlertTriangle size={14} className="shrink-0 text-amber-300" />
                  <span>Contexto demasiado extenso para este modelo</span>
                </div>
                <p className="text-[12px] leading-relaxed text-amber-100/90">
                  {contextOverflow.message}
                </p>
                {contextOverflow.overflowComponent && (
                  <p className="text-[11.5px] text-amber-300/90">
                    Componente con mayor peso: {contextOverflow.overflowComponent}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {contextOverflow.canRetryReduced && onRetryReducedContext && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const effectiveProvider = availableProviders.includes(selectedProvider)
                        ? selectedProvider
                        : availableProviders[0] || '';
                      setStreamingInfo({
                        provider: effectiveProvider,
                        model: modelOverride || activeProviderModel,
                        text: '',
                      });
                      await onRetryReducedContext((info) => setStreamingInfo(info));
                    }}
                    className="btn-base btn-primary py-1.5 text-[12px]"
                  >
                    <RotateCw size={12} />
                    Continuar con contexto reducido
                  </button>
                )}
                {onDismissContextOverflow && (
                  <button
                    type="button"
                    onClick={onDismissContextOverflow}
                    aria-label="Cerrar aviso"
                    className="btn-base btn-ghost p-1 text-amber-200/80 hover:text-amber-100"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

          {!contextOverflow && contextNotice && (
            <div className="mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11.5px] text-sky-200">
              <span className="truncate">
                Contexto optimizado automáticamente
                {contextNotice.estimatedTokensBefore > 0
                  ? ` (~${contextNotice.estimatedTokensBefore.toLocaleString()} → ${contextNotice.estimatedTokensAfter.toLocaleString()} tokens)`
                  : ''}
                {contextNotice.compactedComponents.length > 0
                  ? ` · Ajustado: ${contextNotice.compactedComponents.join(', ')}`
                  : ''}
              </span>
            </div>
          )}

          <div className="composer-glow mx-auto max-w-3xl rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] p-3 transition-colors">
            {pendingAttachments.length > 0 && (
              <div className="mb-2.5 space-y-1.5 border-b border-[var(--border-hairline)] pb-2.5">
                {pendingAttachments.map((att) => {
                  const val = getValidationMeta(att.validationStatus);
                  const hasProblem =
                    att.errors.length > 0 || att.validationStatus === 'spoofed';
                  return (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => setInspectingFile(att)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        {hasProblem ? (
                          <ShieldAlert
                            size={14}
                            className="shrink-0 text-rose-400"
                          />
                        ) : att.warnings.length > 0 ? (
                          <AlertTriangle
                            size={14}
                            className="shrink-0 text-amber-400"
                          />
                        ) : (
                          <FileCheck2
                            size={14}
                            className="shrink-0 text-emerald-400"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[12.5px] font-medium text-slate-100">
                            {att.filename}
                          </div>
                          <div className="tabular-nums truncate text-[11.5px] text-slate-400">
                            {att.formatName} · {att.categoryName} ·{' '}
                            {formatBytes(att.size)} ·{' '}
                            <span className={val.colorClass}>{val.label}</span>
                            {att.hasInlineImage ? ' · Imagen multimodal' : ''}
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectingFile(att)}
                          className="btn-base btn-ghost px-2 py-1 text-[11.5px] text-sky-400"
                        >
                          Detalles
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAttachments((prev) =>
                              prev.filter((item) => item.id !== att.id)
                            )
                          }
                          aria-label={`Quitar ${att.filename}`}
                          className="btn-base btn-ghost p-1 text-slate-400 hover:text-rose-400"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedDocIds.length > 0 && onToggleDocId && (
              <div className="mb-2 flex flex-wrap gap-1.5 border-b border-[var(--border-hairline)] pb-2 text-[11.5px]">
                {selectedDocIds.map((docId) => {
                  const found = libraryDocuments.find((d) => d.id === docId);
                  return (
                    <span
                      key={docId}
                      className="inline-flex items-center gap-1.5 rounded border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 text-indigo-200"
                    >
                      <FileText size={11} />
                      {found?.filename || docId}
                      <button
                        type="button"
                        onClick={() => onToggleDocId(docId)}
                        className="text-slate-400 hover:text-rose-300"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {showLibraryPicker && libraryDocuments.length > 0 && onToggleDocId && (
              <div className="mb-2.5 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 text-[11.5px]">
                <div className="font-semibold text-slate-400">
                  Adjuntar desde Biblioteca de Documentos:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {libraryDocuments.slice(0, 20).map((doc) => {
                    const checked = selectedDocIds.includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => onToggleDocId(doc.id)}
                        className={`rounded border px-2 py-0.5 ${
                          checked
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                            : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {doc.filename}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={3}
              disabled={busy}
              value={draftInput}
              onPaste={handlePaste}
              onChange={(e) => setDraftInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.ctrlKey && e.key === 'Enter') {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Escribe tu mensaje, arrastra archivos aquí o usa @ruta/archivo (Ctrl+Enter para enviar)"
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/70 pt-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-base py-1.5 text-[12px]"
                >
                  <Paperclip size={13} />
                  {uploading ? 'Analizando...' : 'Subir archivo'}
                </button>
                {libraryDocuments.length > 0 && onToggleDocId && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowLibraryPicker((v) => !v)}
                    className="btn-base py-1.5 text-[12px]"
                  >
                    <FileText size={13} />
                    Biblioteca
                  </button>
                )}
                <span className="hidden text-[12px] text-slate-500 sm:inline">
                  Ctrl+Enter para enviar
                </span>
              </div>

              <div className="flex items-center gap-2">
                {busy && (
                  <button
                    type="button"
                    onClick={() => {
                      setStreamingInfo(null);
                      onStopGeneration();
                    }}
                    className="btn-base btn-danger py-1.5 text-[12.5px]"
                  >
                    <Square size={12} />
                    Detener
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    busy ||
                    uploading ||
                    (!draftInput.trim() &&
                      pendingAttachments.length === 0 &&
                      selectedDocIds.length === 0)
                  }
                  onClick={handleSend}
                  className="btn-base btn-primary py-1.5 text-[12.5px]"
                >
                  <Send size={13} />
                  Enviar mensaje
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <FileDetailsModal
        attachment={inspectingFile}
        onClose={() => setInspectingFile(null)}
      />
      <FormatCatalogModal
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
      />
    </div>
  );
}
