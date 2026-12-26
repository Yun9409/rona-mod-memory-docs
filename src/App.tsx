import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  RonaKnowledgeDocumentRecord,
  RonaKnowledgeSearchHit,
  RonaLtmMemoryNodeRecord,
  RonaLtmSettingsRecord,
} from './rona-sdk';
import { ConstellationCanvas } from './ConstellationCanvas';

type MainTab = 'constellation' | 'documents';

interface ToastState {
  message: string;
  isError: boolean;
}

const DEFAULT_LTM_SETTINGS: RonaLtmSettingsRecord = {
  enabled: true,
  autoSummarize: true,
  turnInterval: 4,
  maxInjectedMemories: 6,
  includeCharToCharInSolo: true,
  summarizerEngine: 'auto',
};

const CATEGORY_LABELS: Record<'event' | 'emotion' | 'relationship' | 'fact', string> = {
  event: '사건',
  emotion: '감정',
  relationship: '관계',
  fact: '사실',
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

export const App: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [tab, setTab] = useState<MainTab>('constellation');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [memories, setMemories] = useState<RonaLtmMemoryNodeRecord[]>([]);
  const [ltmSettings, setLtmSettings] = useState<RonaLtmSettingsRecord>(DEFAULT_LTM_SETTINGS);
  const [documents, setDocuments] = useState<RonaKnowledgeDocumentRecord[]>([]);
  const [embeddingProvider, setEmbeddingProvider] = useState<string>('');

  const [scopeFilter, setScopeFilter] = useState<'all' | 'solo' | 'group'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'event' | 'emotion' | 'relationship' | 'fact'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [consolidating, setConsolidating] = useState(false);
  const [savingNode, setSavingNode] = useState(false);

  // Selected node editor state
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<'event' | 'emotion' | 'relationship' | 'fact'>('event');
  const [editSummary, setEditSummary] = useState('');
  const [editDetail, setEditDetail] = useState('');
  const [editEmotion, setEditEmotion] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [editImportance, setEditImportance] = useState<1 | 2 | 3 | 4 | 5>(3);

  // Documents & RAG search state
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [ragQuery, setRagQuery] = useState('');
  const [ragSearching, setRagSearching] = useState(false);
  const [ragHits, setRagHits] = useState<RonaKnowledgeSearchHit[]>([]);

  const showToast = useCallback((message: string, isError = false) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ message, isError });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, isError ? 8000 : 4500);
  }, []);

  const refreshAll = useCallback(async (quiet = false) => {
    if (!window.rona?.memoryDocs) {
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const [memState, docList] = await Promise.all([
        window.rona.memoryDocs.getMemoryState(),
        window.rona.memoryDocs.listDocuments().catch(() => [] as RonaKnowledgeDocumentRecord[]),
      ]);
      if (memState) {
        const list = Array.isArray(memState.memories) ? memState.memories : [];
        setMemories(list);
        if (memState.settings) setLtmSettings({ ...DEFAULT_LTM_SETTINGS, ...memState.settings });
        if (memState.embeddingProvider) setEmbeddingProvider(memState.embeddingProvider);
        setSelectedId((prev) => (prev && list.some((m) => m.id === prev) ? prev : list[0]?.id || null));
      }
      setDocuments(Array.isArray(docList) ? docList : []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '장기 기억과 문서 정보를 불러오지 못했습니다.', true);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void (async () => {
      try {
        const info = await window.rona?.info?.get?.();
        if (info?.theme) document.documentElement.classList.toggle('dark', info.theme === 'dark');
        const lp = info?.launchPayload as { tab?: string } | undefined;
        if (lp?.tab === 'documents') setTab('documents');
      } catch {}
    })();
    const unsub = window.rona?.ui?.onThemeChange?.((theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    });
    void refreshAll();
    return () => {
      unsub?.();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [refreshAll]);

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((m) => {
      if (scopeFilter !== 'all' && m.scope !== scopeFilter) return false;
      if (categoryFilter !== 'all' && (m.category || 'event') !== categoryFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.detail.toLowerCase().includes(q) ||
        m.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [memories, scopeFilter, categoryFilter, searchQuery]);

  const selectedMemory = useMemo(
    () => memories.find((m) => m.id === selectedId) || filteredMemories[0] || null,
    [memories, filteredMemories, selectedId]
  );

  useEffect(() => {
    if (!selectedMemory) return;
    setEditTitle(selectedMemory.title);
    setEditCategory(selectedMemory.category || 'event');
    setEditSummary(selectedMemory.summary);
    setEditDetail(selectedMemory.detail);
    setEditEmotion(selectedMemory.emotion);
    setEditKeywords((selectedMemory.keywords || []).join(', '));
    setEditImportance(selectedMemory.importance || 3);
  }, [selectedMemory?.id]);

  const handleCreateMemory = async () => {
    if (!window.rona?.memoryDocs) return;
    const fresh: RonaLtmMemoryNodeRecord = {
      id: `ltm-${Date.now()}`,
      scope: 'solo',
      sessionId: 'manual',
      sessionName: '직접 기록',
      turnRange: [0, 0],
      category: 'event',
      title: '새 장기 기억',
      summary: '중요한 대화 내용을 요약해 두세요.',
      detail: '',
      keywords: [],
      emotion: '평온',
      importance: 4,
      participants: [],
      interactions: [],
      sourceExcerpt: '',
      pinned: true,
      createdAt: new Date().toISOString(),
    };
    try {
      const res = await window.rona.memoryDocs.upsertMemories([fresh]);
      if (res.memories) setMemories(res.memories);
      else setMemories((prev) => [fresh, ...prev]);
      setSelectedId(fresh.id);
      showToast('새 기억 노드를 추가했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '기억 노드 추가에 실패했습니다.', true);
    }
  };

  const handleSaveSelectedMemory = async () => {
    if (!selectedMemory || !window.rona?.memoryDocs) return;
    setSavingNode(true);
    const updated: RonaLtmMemoryNodeRecord = {
      ...selectedMemory,
      title: editTitle.trim() || '제목 없는 기억',
      category: editCategory,
      summary: editSummary.trim(),
      detail: editDetail.trim(),
      emotion: editEmotion.trim() || '평온',
      keywords: editKeywords
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      importance: editImportance,
      updatedAt: new Date().toISOString(),
    };
    try {
      const res = await window.rona.memoryDocs.upsertMemories([updated]);
      if (res.memories) setMemories(res.memories);
      else setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      showToast('기억 노드를 저장했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '기억 노드 저장에 실패했습니다.', true);
    } finally {
      setSavingNode(false);
    }
  };

  const handleTogglePin = async (node: RonaLtmMemoryNodeRecord) => {
    if (!window.rona?.memoryDocs) return;
    const updated = { ...node, pinned: !node.pinned, updatedAt: new Date().toISOString() };
    try {
      const res = await window.rona.memoryDocs.upsertMemories([updated]);
      if (res.memories) setMemories(res.memories);
      else setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '고정 상태 변경에 실패했습니다.', true);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    if (!window.rona?.memoryDocs) return;
    try {
      const res = await window.rona.memoryDocs.deleteMemories([id]);
      if (res.memories) setMemories(res.memories);
      else setMemories((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) setSelectedId(null);
      showToast('기억 노드를 삭제했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '기억 삭제에 실패했습니다.', true);
    }
  };

  const handleUpdateSettings = async (patch: Partial<RonaLtmSettingsRecord>) => {
    const optimistic = { ...ltmSettings, ...patch };
    setLtmSettings(optimistic);
    if (!window.rona?.memoryDocs) return;
    try {
      const res = await window.rona.memoryDocs.updateMemorySettings(patch);
      if (res.settings) setLtmSettings({ ...DEFAULT_LTM_SETTINGS, ...res.settings });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '기억 설정 저장에 실패했습니다.', true);
    }
  };

  const handleConsolidateNow = async () => {
    if (!window.rona?.memoryDocs || consolidating) return;
    setConsolidating(true);
    try {
      const res = await window.rona.memoryDocs.consolidateNow({ force: true });
      if (!res.ok) throw new Error(res.error || '기억 정리에 실패했습니다.');
      if (res.memories) setMemories(res.memories);
      else await refreshAll(true);
      showToast(res.message || `기억 ${res.createdCount}건을 새로 정리했습니다.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '기억 정리 중 오류가 발생했습니다.', true);
    } finally {
      setConsolidating(false);
    }
  };

  const handleUploadDocument = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !window.rona?.memoryDocs) return;
    setUploadingDoc(true);
    try {
      const base64Data = await fileToBase64(file);
      const res = await window.rona.memoryDocs.importDocument({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        scope: 'global',
      });
      if (!res.ok) throw new Error(res.error || '문서 등록에 실패했습니다.');
      await refreshAll(true);
      showToast(`"${file.name}" 문서를 지식베이스에 등록했습니다.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '문서 업로드에 실패했습니다.', true);
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!window.rona?.memoryDocs) return;
    try {
      await window.rona.memoryDocs.deleteDocument(docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      showToast('참조 문서를 삭제했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '문서 삭제에 실패했습니다.', true);
    }
  };

  const handleSearchKnowledge = async () => {
    const q = ragQuery.trim();
    if (!q || !window.rona?.memoryDocs) return;
    setRagSearching(true);
    try {
      const res = await window.rona.memoryDocs.searchKnowledge({ query: q, topK: 8 });
      if (!res.ok) throw new Error(res.error || '문서 검색에 실패했습니다.');
      setRagHits(Array.isArray(res.hits) ? res.hits : []);
      if (res.hits.length === 0) showToast('일치하는 문서 구절을 찾지 못했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '지식 검색에 실패했습니다.', true);
    } finally {
      setRagSearching(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 pt-3 pb-24">
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Header */}
        <section className="kora-surface rounded-[22px] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, #8B5CF6 14%, transparent)',
                  border: '1px solid color-mix(in srgb, #8B5CF6 28%, transparent)',
                  color: '#8B5CF6',
                }}
              >
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold truncate">장기 기억 · 문서</h1>
                <p className="text-xs text-[var(--kora-text-muted)] truncate">
                  기억 노드 {memories.length}개 · 참조 문서 {documents.length}개
                  {embeddingProvider ? ` · 임베딩 ${embeddingProvider}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loading}
              className="kora-btn-glass min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>새로고침</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)]">
            <button
              type="button"
              onClick={() => setTab('constellation')}
              className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                tab === 'constellation' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>기억 별자리</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('documents')}
              className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                tab === 'documents' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>참조 문서 지식베이스</span>
            </button>
          </div>
        </section>

        {tab === 'constellation' && (
          <div className="space-y-4">
            {/* Constellation 3D Canvas */}
            <section className="kora-surface rounded-[22px] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">장기 기억 별자리 지도</h2>
                  <p className="text-xs text-[var(--kora-text-muted)]">
                    화면을 드래그해 회전하고 별을 눌러 기억 상세 내용을 확인하거나 편집하세요.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAutoOrbit((v) => !v)}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                      autoOrbit ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/40' : 'kora-btn-glass'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>{autoOrbit ? '자동 회전 켜짐' : '자동 회전 꺼짐'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen((v) => !v)}
                    className="kora-btn-glass min-h-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>기억 설정</span>
                  </button>
                  <button
                    type="button"
                    disabled={consolidating}
                    onClick={() => void handleConsolidateNow()}
                    className="kora-btn-primary min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {consolidating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    <span>지금 기억 정리</span>
                  </button>
                </div>
              </div>

              <ConstellationCanvas
                memories={filteredMemories}
                selectedId={selectedMemory?.id || null}
                onSelect={(id) => setSelectedId(id)}
                autoOrbit={autoOrbit}
              />

              {settingsOpen && (
                <div className="rounded-2xl border border-[var(--kora-border)] bg-[var(--kora-surface-2)] p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                        자동 요약 주기 · {ltmSettings.turnInterval}턴마다
                      </span>
                      <input
                        type="range"
                        min={2}
                        max={20}
                        value={ltmSettings.turnInterval}
                        onChange={(e) => void handleUpdateSettings({ turnInterval: Number(e.target.value) })}
                        className="w-full h-10 accent-violet-500"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                        대화 주입 기억 수 · {ltmSettings.maxInjectedMemories}개
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={12}
                        value={ltmSettings.maxInjectedMemories}
                        onChange={(e) => void handleUpdateSettings({ maxInjectedMemories: Number(e.target.value) })}
                        className="w-full h-10 accent-violet-500"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">요약 엔진</span>
                      <select
                        value={ltmSettings.summarizerEngine || 'auto'}
                        onChange={(e) =>
                          void handleUpdateSettings({
                            summarizerEngine: e.target.value as 'auto' | 'mlkit_summarization' | 'llm',
                          })
                        }
                        className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                      >
                        <option value="auto">자동 선택</option>
                        <option value="mlkit_summarization">기기 내장 요약 우선</option>
                        <option value="llm">주 대화 모델 사용</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ltmSettings.enabled}
                        onChange={(e) => void handleUpdateSettings({ enabled: e.target.checked })}
                        className="w-4 h-4 accent-violet-500"
                      />
                      <span>장기 기억 활성화</span>
                    </label>
                    <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ltmSettings.autoSummarize}
                        onChange={(e) => void handleUpdateSettings({ autoSummarize: e.target.checked })}
                        className="w-4 h-4 accent-violet-500"
                      />
                      <span>대화 자동 기억 요약</span>
                    </label>
                    <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ltmSettings.includeCharToCharInSolo}
                        onChange={(e) => void handleUpdateSettings({ includeCharToCharInSolo: e.target.checked })}
                        className="w-4 h-4 accent-violet-500"
                      />
                      <span>그룹 기억을 1:1 대화에도 반영</span>
                    </label>
                  </div>
                </div>
              )}
            </section>

            {/* Filter + Memory List & Editor */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <section className="lg:col-span-5 kora-surface rounded-[22px] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">기억 목록 · {filteredMemories.length}개</h3>
                  <button
                    type="button"
                    onClick={() => void handleCreateMemory()}
                    className="kora-btn-primary min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>추가</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--kora-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="기억 제목, 요약, 키워드 검색"
                    className="kora-input w-full min-h-[44px] pl-9 pr-3 rounded-xl text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={scopeFilter}
                    onChange={(e) => setScopeFilter(e.target.value as 'all' | 'solo' | 'group')}
                    className="kora-input min-h-[40px] px-2.5 rounded-xl text-xs"
                  >
                    <option value="all">전체 범위</option>
                    <option value="solo">1:1 대화 기억</option>
                    <option value="group">그룹 대화 기억</option>
                  </select>
                  <select
                    value={categoryFilter}
                    onChange={(e) =>
                      setCategoryFilter(e.target.value as 'all' | 'event' | 'emotion' | 'relationship' | 'fact')
                    }
                    className="kora-input min-h-[40px] px-2.5 rounded-xl text-xs"
                  >
                    <option value="all">전체 분류</option>
                    <option value="event">사건</option>
                    <option value="emotion">감정</option>
                    <option value="relationship">관계</option>
                    <option value="fact">사실</option>
                  </select>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
                  {filteredMemories.length === 0 ? (
                    <div className="kora-glass-tile rounded-2xl p-5 text-center text-xs text-[var(--kora-text-muted)]">
                      표시할 장기 기억이 없습니다.
                    </div>
                  ) : (
                    filteredMemories.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedId(m.id)}
                        className={`w-full text-left rounded-2xl border p-3 space-y-1 transition ${
                          selectedMemory?.id === m.id
                            ? 'border-violet-500/60 bg-violet-500/10'
                            : 'kora-glass-tile'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold truncate">{m.title}</span>
                          <span className="text-[10.5px] px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-600 dark:text-violet-300 shrink-0">
                            {CATEGORY_LABELS[m.category || 'event']} · 중요도 {m.importance}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--kora-text-muted)] line-clamp-2">{m.summary}</p>
                      </button>
                    ))
                  )}
                </div>
              </section>

              <section className="lg:col-span-7 kora-surface rounded-[22px] p-4 space-y-3">
                {!selectedMemory ? (
                  <div className="p-8 text-center text-xs text-[var(--kora-text-muted)]">
                    왼쪽 목록이나 별자리 지도에서 기억 노드를 선택해 편집하세요.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">선택한 기억 편집</h3>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(selectedMemory)}
                          className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                            selectedMemory.pinned
                              ? 'bg-amber-500/18 text-amber-600 dark:text-amber-300 border border-amber-500/40'
                              : 'kora-btn-glass'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                          <span>{selectedMemory.pinned ? '고정됨' : '고정'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMemory(selectedMemory.id)}
                          className="kora-btn-glass min-h-[40px] px-3 rounded-xl text-xs font-semibold text-rose-500 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>삭제</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1 block">
                        <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">제목</span>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                        />
                      </label>
                      <label className="space-y-1 block">
                        <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">분류</span>
                        <select
                          value={editCategory}
                          onChange={(e) =>
                            setEditCategory(e.target.value as 'event' | 'emotion' | 'relationship' | 'fact')
                          }
                          className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                        >
                          <option value="event">사건</option>
                          <option value="emotion">감정</option>
                          <option value="relationship">관계</option>
                          <option value="fact">사실</option>
                        </select>
                      </label>
                      <label className="space-y-1 block">
                        <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">감정 태그</span>
                        <input
                          type="text"
                          value={editEmotion}
                          onChange={(e) => setEditEmotion(e.target.value)}
                          className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                        />
                      </label>
                      <label className="space-y-1 block">
                        <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                          중요도 · {editImportance}단계
                        </span>
                        <input
                          type="range"
                          min={1}
                          max={5}
                          step={1}
                          value={editImportance}
                          onChange={(e) => setEditImportance(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                          className="w-full h-11 accent-violet-500"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">핵심 요약</span>
                      <textarea
                        rows={2}
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        className="kora-input w-full px-3 py-2 rounded-xl text-xs"
                      />
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">상세 내용</span>
                      <textarea
                        rows={3}
                        value={editDetail}
                        onChange={(e) => setEditDetail(e.target.value)}
                        className="kora-input w-full px-3 py-2 rounded-xl text-xs"
                      />
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">검색 키워드</span>
                      <input
                        type="text"
                        value={editKeywords}
                        onChange={(e) => setEditKeywords(e.target.value)}
                        placeholder="쉼표로 구분해 입력"
                        className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                      />
                    </label>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingNode}
                        onClick={() => void handleSaveSelectedMemory()}
                        className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        {savingNode ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        <span>기억 저장</span>
                      </button>
                    </div>
                  </>
                )}
              </section>
            </div>
          </div>
        )}

        {tab === 'documents' && (
          <div className="space-y-4">
            {/* Upload Card */}
            <section className="kora-surface rounded-[22px] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold">한국어 참조 문서 지식베이스</h2>
                  <p className="text-xs text-[var(--kora-text-muted)]">
                    PDF, TXT, MD 문서를 등록하면 한국어 분할 색인 후 대화 중 자동으로 검색·인용합니다.
                  </p>
                </div>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,text/plain,text/markdown,application/pdf"
                    onChange={(e) => void handleUploadDocument(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingDoc}
                    onClick={() => fileInputRef.current?.click()}
                    className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {uploadingDoc ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>문서 파일 올리기</span>
                  </button>
                </div>
              </div>

              {documents.length === 0 ? (
                <div className="kora-glass-tile rounded-2xl p-6 text-center text-xs text-[var(--kora-text-muted)]">
                  등록된 참조 문서가 없습니다. PDF, TXT, MD 문서를 추가해 지식베이스를 구성해 보세요.
                </div>
              ) : (
                <div className="space-y-2">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="kora-glass-tile rounded-2xl px-3.5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <FileText className="w-5 h-5 text-violet-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold truncate">{doc.title || doc.fileName}</div>
                          <div className="text-[11px] text-[var(--kora-text-muted)] truncate">
                            {doc.fileName} · {formatBytes(doc.sizeBytes)} · 분할 {doc.chunkCount}조각
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDocument(doc.id)}
                        className="kora-btn-glass min-h-[44px] min-w-[44px] rounded-xl inline-flex items-center justify-center text-rose-500 shrink-0"
                        title="문서 삭제"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Knowledge Search Tester */}
            <section className="kora-surface rounded-[22px] p-4 space-y-3">
              <h2 className="text-sm font-bold">지식베이스 검색 테스트</h2>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="text"
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchKnowledge();
                  }}
                  placeholder="문서에서 찾고 싶은 질문이나 키워드를 입력하세요"
                  className="kora-input flex-1 min-w-[180px] min-h-[44px] px-3.5 rounded-xl text-xs"
                />
                <button
                  type="button"
                  disabled={ragSearching || !ragQuery.trim()}
                  onClick={() => void handleSearchKnowledge()}
                  className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45"
                >
                  {ragSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>검색 실행</span>
                </button>
              </div>

              {ragHits.length > 0 && (
                <div className="space-y-2">
                  {ragHits.map((hit, i) => (
                    <div key={`${hit.docId}-${i}`} className="kora-glass-tile rounded-2xl p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold truncate">{hit.docTitle}</span>
                        <span className="text-[11px] text-violet-500 font-semibold tabular-nums shrink-0">
                          유사도 {(hit.score * 100).toFixed(1)}%
                        </span>
                      </div>
                      <p className="text-xs text-[var(--kora-text-secondary)] whitespace-pre-wrap leading-relaxed">
                        {hit.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {toast && (
        <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,34rem)]">
          <div
            className={`rounded-2xl border px-4 py-3 shadow-2xl flex items-center justify-between gap-3 text-xs font-medium ${
              toast.isError
                ? 'border-rose-400/70 bg-rose-600 text-white'
                : 'border-violet-400/50 bg-slate-900/95 text-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {toast.isError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 text-violet-300 shrink-0" />}
              <span className="break-words">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="min-h-[34px] px-2.5 rounded-xl bg-white/15 text-white text-xs font-semibold shrink-0"
            >
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
