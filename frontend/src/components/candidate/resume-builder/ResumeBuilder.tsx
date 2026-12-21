'use client';

import FirstResumeGuide from './FirstResumeGuide';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CircleAlert,
  Crown,
  Eye,
  FileText,
  FileUser,
  Loader2,
  Redo2,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Tabs from '@/components/ui/Tabs';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import { confirmBeforeGenerate } from './confirm-generate';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { useEntitlements } from '@/hooks/use-entitlements';
import { candidateService } from '@/services/candidate.service';
import { resumeBuilderService } from '@/services/resume-builder.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';
import type { ResumeCheck } from '@/types/resume-checkup';
import type {
  PremiumFeature,
  ResumeBuilderData,
  ResumeDesignRecord,
  ResumeDesignSettings,
  ResumePreviewResult,
  ResumeSheetSource,
} from '@/types/resume-builder';
import { premiumFeaturesOf, sameDesign, withoutPremium } from './design-utils';
import { fitsOnePage, measureSheet, searchFit } from './fit-search';
import { ResumeFontFaces } from './FontControl';
import LivePreview from './LivePreview';
import TemplateTab from './TemplateTab';
import DesignTab from './DesignTab';
import SectionsTab from './SectionsTab';
import DetailsTab from './DetailsTab';
import VersionMenu from './VersionMenu';
import { GeneratedDialog, PremiumNeededDialog } from './BuilderDialogs';
import ResumeCheckup, { CheckupButton } from './ResumeCheckup';

const PREMIUM_KEY = 'feature.candidate_ai_resume_premium';
const BUILDER_KEY = ['candidate', 'resume-builder'];
type Tab = 'template' | 'design' | 'sections' | 'details';
type Settings = ResumeDesignSettings;

/** "26 Nov": when a PDF was made */
const dayOf = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    : 'an earlier date';

/** Errors that pause the Premium preview (the server is busy, or asked too often) */
const PAUSED = new Set([
  'RESUME_PREVIEW_BUSY',
  'RESUME_PREVIEW_LIMIT',
  'RESUME_PREVIEW_DAILY_LIMIT',
]);

/**
 * The resume builder (25 Nov 2026): the candidate's resume in any of the
 * 15 templates, designed in a panel and previewed live, saved as versions.
 */
export default function ResumeBuilder() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: BUILDER_KEY,
    queryFn: () => resumeBuilderService.getBuilder(),
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    // Never kept after the page closes: a cached copy could hold designs older
    // than the saved ones, and the first change would save them back
    gcTime: 0,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
      </div>
    );
  }
  if (isError || !data?.data) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="text-sm text-[var(--text-muted)]">The resume builder couldn’t be loaded.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
          <Link
            href={`${ROUTES.CANDIDATE.PROFILE}?section=resume`}
            className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
          >
            Back to my profile
          </Link>
        </div>
      </div>
    );
  }
  return <Workspace initial={data.data} />;
}

function Workspace({ initial }: { initial: ResumeBuilderData }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { hasFeature, snapshot } = useEntitlements();
  const upgrade = useUpgradeModal();
  const isPremium = snapshot ? hasFeature(PREMIUM_KEY) : initial.premium;

  const start = initial.designs.find((d) => d.isDefault) ?? initial.designs[0];
  const [designs, setDesigns] = useState<ResumeDesignRecord[]>(initial.designs);
  const [activeId, setActiveId] = useState(start.id);
  const [draft, setDraft] = useState<Settings>(start.settings);
  const [history, setHistory] = useState<{ past: Settings[]; future: Settings[] }>({
    past: [],
    future: [],
  });
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(start.settings));
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [tab, setTab] = useState<Tab>('template');
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit');
  const [preview, setPreview] = useState<ResumePreviewResult | null>(null);
  // The design the preview shows (the one-page search starts only from a current one)
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [previewUpdating, setPreviewUpdating] = useState(true);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [galleryMode, setGalleryMode] = useState<'mine' | 'sample'>('mine');
  const [gallery, setGallery] = useState<Record<string, ResumeSheetSource> | undefined>(undefined);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [pages, setPages] = useState(1);
  // One page: a search running, and whether even the last step runs over
  const [fitting, setFitting] = useState(false);
  const [fitOverflow, setFitOverflow] = useState(false);
  // What made the last change: the candidate, or the one-page search
  const changeKind = useRef<'user' | 'fit'>('user');
  const fitRun = useRef(0);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [premiumDialog, setPremiumDialog] = useState<PremiumFeature[] | null>(null);
  // The version whose PDF was just made (the dialog opens it through the API)
  const [generated, setGenerated] = useState<{ designId: string } | null>(null);
  const [usingAsProfile, setUsingAsProfile] = useState(false);
  const [checkupOpen, setCheckupOpen] = useState(false);
  const inflight = useRef<Promise<unknown> | null>(null);
  const dirtyRef = useRef(false);

  const template = initial.templates.find((t) => t.id === draft.templateId) ?? initial.templates[0];
  const active = designs.find((d) => d.id === activeId);
  // A version kept from Premium (not the default): Premium again, or make it the default
  const versionLocked = !isPremium && designs.length > 1 && active?.isDefault === false;
  const premiumUsed: PremiumFeature[] = [
    ...(versionLocked ? (['versions'] as const) : []),
    ...premiumFeaturesOf(draft, initial),
  ];
  const locked = !isPremium && premiumUsed.length > 0;
  const dirty = JSON.stringify(draft) !== savedJson;
  const limit = isPremium ? initial.limits.designs.premium : initial.limits.designs.free;
  // The resume checkup in this design: each preview brings it as the design
  // changes (its own headline and summary count; what it hides isn't asked for)
  const checkup = preview?.checkup ?? initial.readiness;
  // The version's PDF: the preview's word on it while it is about the same
  // file (it follows the design as it changes), else what the list knows
  const pdfNow =
    preview?.pdf && active?.pdf && preview.pdf.url === active.pdf.url
      ? preview.pdf
      : (active?.pdf ?? null);

  // ── Changes, undo and redo ──────────────────────────────────────────
  // Changes to the same control in quick succession (a slider drag, typing)
  // are one step to undo
  const lastChange = useRef<{ key: string; at: number } | null>(null);
  const apply = (next: Settings, key?: string) => {
    if (sameDesign(next, draft)) return;
    const now = Date.now();
    const merge = Boolean(
      key && lastChange.current?.key === key && now - lastChange.current.at < 1500,
    );
    lastChange.current = key ? { key, at: now } : null;
    if (!merge) setHistory((h) => ({ past: [...h.past.slice(-59), draft], future: [] }));
    changeKind.current = 'user';
    fitRun.current++;
    setDraft(next);
  };
  const update = (fn: (d: Settings) => Settings, key?: string) => apply(fn(draft), key);
  const undo = () => {
    const prev = history.past[history.past.length - 1];
    if (!prev) return;
    lastChange.current = null;
    setHistory({
      past: history.past.slice(0, -1),
      future: [draft, ...history.future].slice(0, 60),
    });
    changeKind.current = 'user';
    fitRun.current++;
    setDraft(prev);
  };
  const redo = () => {
    const next = history.future[0];
    if (!next) return;
    lastChange.current = null;
    setHistory({ past: [...history.past, draft].slice(-60), future: history.future.slice(1) });
    changeKind.current = 'user';
    fitRun.current++;
    setDraft(next);
  };

  // Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Y), outside text fields
  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  useEffect(() => {
    undoRef.current = undo;
    redoRef.current = redo;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoRef.current();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Saving: a moment after each change ─────────────────────────────
  // A saved record knows its PDF but not its status (the profile isn't read
  // on each save): the status the builder has stays while the PDF is the same
  const replaceDesign = useCallback((record: ResumeDesignRecord) => {
    setDesigns((list) =>
      list.map((d) =>
        d.id !== record.id
          ? d
          : { ...record, pdf: record.pdf && d.pdf?.url === record.pdf.url ? d.pdf : record.pdf },
      ),
    );
  }, []);

  useEffect(() => {
    dirtyRef.current = dirty || saveState === 'saving';
  }, [dirty, saveState]);

  useEffect(() => {
    const json = JSON.stringify(draft);
    if (json === savedJson) return;
    const id = activeId;
    const timer = setTimeout(() => {
      setSaveState('saving');
      const request = resumeBuilderService
        .updateDesign(id, { settings: draft })
        .then((res) => {
          setSavedJson(json);
          if (res.data) replaceDesign(res.data);
          setSaveState('saved');
        })
        .catch(() => setSaveState('error'));
      inflight.current = request;
    }, 900);
    return () => clearTimeout(timer);
  }, [draft, activeId, savedJson, replaceDesign]);

  // Leaving with a change not yet saved: the browser asks first
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Leaving inside the site (the back arrow, the menu, the browser's Back): the
  // page is gone before the save's moment comes, and its timer goes with it.
  // Before 26 Nov 2026 a change made in the second before leaving was lost.
  // The latest design is saved on the way out; a failure says so.
  const saveOnLeave = useRef<() => void>(() => undefined);
  useEffect(() => {
    saveOnLeave.current = () => {
      if (JSON.stringify(draft) === savedJson) return;
      // After a save already on its way, so the latest one lands last
      const before = inflight.current?.catch(() => undefined) ?? Promise.resolve();
      void before
        .then(() => resumeBuilderService.updateDesign(activeId, { settings: draft }))
        .catch(() => showToast.error('Your last change to the resume design wasn’t saved.'));
    };
  });
  useEffect(() => {
    const leaving = saveOnLeave;
    return () => leaving.current();
  }, []);

  /** Saves the current design now (before a PDF, a version switch or the text). */
  const flushSave = async (): Promise<boolean> => {
    if (inflight.current) await inflight.current.catch(() => undefined);
    const json = JSON.stringify(draft);
    if (json === savedJson) return true;
    setSaveState('saving');
    try {
      const res = await resumeBuilderService.updateDesign(activeId, { settings: draft });
      setSavedJson(json);
      if (res.data) replaceDesign(res.data);
      setSaveState('saved');
      return true;
    } catch {
      setSaveState('error');
      return false;
    }
  };

  // ── The live preview ───────────────────────────────────────────────
  // A Premium design without Premium comes as a picture the server draws:
  // asked for a little less eagerly. One page as a picture: the server finds
  // the step that fits in the same request, after a change of the candidate's
  const previewDelay = locked ? 650 : 260;
  useEffect(() => {
    const controller = new AbortController();
    const fitSearch = locked && draft.detail === 'onepage' && changeKind.current === 'user';
    const timer = setTimeout(() => {
      setPreviewUpdating(true);
      resumeBuilderService
        .preview(draft, { signal: controller.signal, designId: activeId, fitSearch })
        .then((res) => {
          const data = res.data;
          if (!data) return;
          setPreviewFailed(false);
          setPreviewNotice(null);
          if (fitSearch && data.fit) {
            setFitOverflow(data.fit.fits === false);
            if (data.fit.step !== draft.fit) {
              // Showing it already; the request for the new step is drawn from the cache
              const fitted = { ...draft, fit: data.fit.step };
              changeKind.current = 'fit';
              setPreview(data);
              setPreviewFor(JSON.stringify(fitted));
              setDraft(fitted);
              return;
            }
          }
          setPreview(data);
          setPreviewFor(JSON.stringify(draft));
        })
        .catch((e) => {
          if (controller.signal.aborted) return;
          const err = e as ApiError;
          // The Premium preview paused: the last one stays, with a note
          if (err.code && PAUSED.has(err.code)) setPreviewNotice(err.message);
          else setPreviewFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setPreviewUpdating(false);
        });
    }, previewDelay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // isPremium: an upgrade (or a plan ending) redraws without the mark
  }, [draft, activeId, previewNonce, isPremium, previewDelay, locked]);

  // ── The gallery: your resume in every template ───────────────────
  const galleryKey = JSON.stringify({ ...draft, templateId: 'classic' });
  useEffect(() => {
    if (tab !== 'template' || galleryMode !== 'mine') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setGalleryLoading(true);
      resumeBuilderService
        .gallery(JSON.parse(galleryKey) as Settings, controller.signal)
        .then((res) => {
          if (res.data) {
            setGallery(
              Object.fromEntries(
                Object.entries(res.data).map(([id, v]) => [
                  id,
                  { html: v.html, image: v.image, sample: v.sample },
                ]),
              ),
            );
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setGalleryLoading(false);
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [galleryKey, tab, galleryMode, isPremium]);

  const { data: samples, isLoading: samplesLoading } = useQuery({
    queryKey: ['candidate', 'resume-template-previews'],
    queryFn: () => candidateService.getResumeTemplatePreviews(),
    enabled: galleryMode === 'sample',
    staleTime: 60 * 60 * 1000,
  });

  // ── Page count, and keeping it to one page ─────────────────────────
  /**
   * One page as HTML: the smallest step of the ladder that fits, found by
   * laying steps out off screen (the server only renders HTML for them), so
   * the preview changes once, to the result. Runs after each change of the
   * candidate's (a change can make room as well as take it).
   */
  const fitOnePage = async (base: Settings, currentFits: boolean) => {
    const run = ++fitRun.current;
    setFitting(true);
    try {
      const result = await searchFit(
        async (step) => {
          if (run !== fitRun.current) throw new Error('cancelled');
          const res = await resumeBuilderService.preview(
            { ...base, fit: step },
            { designId: activeId, record: false },
          );
          const r = res.data;
          if (!r) return false;
          const height = r.image ? r.image.sheetHeight : await measureSheet(r.html ?? '', r.page);
          return fitsOnePage(height, r.page);
        },
        base.fit,
        initial.onePageMax,
        { step: base.fit, fits: currentFits },
      );
      if (run !== fitRun.current) return;
      setFitOverflow(!result.fits);
      if (result.step !== base.fit) {
        changeKind.current = 'fit';
        setDraft({ ...base, fit: result.step });
      }
    } catch {
      // Cancelled by a newer change, or the preview failed: it stays as it is
    } finally {
      if (run === fitRun.current) setFitting(false);
    }
  };

  const onMeasured = (count: number, source: string) => {
    setPages(count);
    if (source !== (preview?.html ?? preview?.image?.src)) return;
    // Only for the design on screen now, after a change of the candidate's
    if (previewFor !== JSON.stringify(draft) || changeKind.current !== 'user') return;
    if (draft.detail !== 'onepage' || !preview?.html) return;
    void fitOnePage(draft, count <= 1);
  };

  const makeOnePage = () => update((d) => ({ ...d, detail: 'onepage' }));

  // ── Versions ───────────────────────────────────────────────────────
  const openUpgrade = () => upgrade.open({ feature: PREMIUM_KEY });
  const refreshDesignList = () =>
    queryClient.invalidateQueries({ queryKey: ['candidate', 'resume-designs'] });
  // Leaving the builder: the profile page's card shows what was saved here
  useEffect(
    () => () => {
      queryClient.invalidateQueries({ queryKey: ['candidate', 'resume-designs'] });
    },
    [queryClient],
  );

  const switchTo = async (id: string) => {
    if (id === activeId) return;
    setBusy(true);
    await flushSave();
    const target = designs.find((d) => d.id === id);
    if (target) {
      setActiveId(id);
      changeKind.current = 'user';
      fitRun.current++;
      setDraft(target.settings);
      setSavedJson(JSON.stringify(target.settings));
      setHistory({ past: [], future: [] });
    }
    setBusy(false);
  };

  const duplicate = async () => {
    if (!isPremium) {
      openUpgrade();
      return;
    }
    const name = await promptDialog({
      title: 'Save as a new version',
      label: 'Name',
      message: 'A copy of this design, to aim at another role. You can keep up to five.',
      defaultValue: `${active?.name ?? 'My resume'} (copy)`,
      confirmLabel: 'Save version',
      required: true,
    });
    if (name === null) return;
    setBusy(true);
    try {
      await flushSave();
      const res = await resumeBuilderService.createDesign({ name, copyOf: activeId });
      if (res.data) {
        const created = res.data;
        setDesigns((list) => [...list, created]);
        setActiveId(created.id);
        changeKind.current = 'user';
        setDraft(created.settings);
        setSavedJson(JSON.stringify(created.settings));
        setHistory({ past: [], future: [] });
        refreshDesignList();
        showToast.success(`“${created.name}” saved.`);
      }
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'PAYMENT_REQUIRED') openUpgrade();
      else showToast.error(err.message || 'The version couldn’t be saved.');
    } finally {
      setBusy(false);
    }
  };

  const rename = async () => {
    const name = await promptDialog({
      title: 'Rename this version',
      label: 'Name',
      defaultValue: active?.name ?? '',
      confirmLabel: 'Rename',
      required: true,
    });
    if (name === null) return;
    try {
      const res = await resumeBuilderService.updateDesign(activeId, { name });
      if (res.data) replaceDesign(res.data);
      refreshDesignList();
    } catch (e) {
      showToast.error((e as ApiError).message || 'The name couldn’t be saved.');
    }
  };

  const makeDefault = async () => {
    try {
      await resumeBuilderService.updateDesign(activeId, { isDefault: true });
      setDesigns((list) => list.map((d) => ({ ...d, isDefault: d.id === activeId })));
      refreshDesignList();
      showToast.success('This is your default resume now.');
    } catch (e) {
      showToast.error((e as ApiError).message || 'That didn’t work. Please try again.');
    }
  };

  const remove = async () => {
    const confirmed = await confirmDialog({
      title: 'Delete this version',
      message: `“${active?.name ?? 'This version'}” and its design will be deleted, with its PDF unless it’s your profile resume. Applications you’ve sent keep the resume they were sent with.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const res = await resumeBuilderService.deleteDesign(activeId);
      const defaultId = res.data?.defaultId;
      const rest = designs
        .filter((d) => d.id !== activeId)
        .map((d) => ({ ...d, isDefault: d.id === defaultId }));
      const next = rest.find((d) => d.id === defaultId) ?? rest[0];
      setDesigns(rest);
      refreshDesignList();
      if (next) {
        setActiveId(next.id);
        changeKind.current = 'user';
        fitRun.current++;
        setDraft(next.settings);
        setSavedJson(JSON.stringify(next.settings));
        setHistory({ past: [], future: [] });
      }
    } catch (e) {
      showToast.error((e as ApiError).message || 'The version couldn’t be deleted.');
    } finally {
      setBusy(false);
    }
  };

  // ── Making the PDF ─────────────────────────────────────────────────
  const generate = async () => {
    if (!checkup.canGenerate) {
      setCheckupOpen(true);
      return;
    }
    if (locked) {
      setPremiumDialog(premiumUsed);
      return;
    }
    // Experienced, and no job on it: asked, never blocked (27 Nov 2026)
    if (!(await confirmBeforeGenerate(checkup.checks))) return;
    setGenerating(true);
    try {
      await flushSave();
      const res = await resumeBuilderService.generate(activeId, draft);
      if (res.data) {
        // One page: the PDF needed a later step (the profile grew); the version keeps it
        if (typeof res.data.fit === 'number' && res.data.fit !== draft.fit) {
          const fitted = { ...draft, fit: res.data.fit };
          changeKind.current = 'fit';
          setDraft(fitted);
          setSavedJson(JSON.stringify(fitted));
        }
        const made = res.data;
        setGenerated({ designId: activeId });
        // The version keeps this PDF; the profile resume is it only when it was
        // this version's earlier PDF (or already this one)
        setDesigns((list) =>
          list.map((d) =>
            d.id === activeId
              ? {
                  ...d,
                  lastGeneratedAt: made.generatedAt,
                  pdf: {
                    url: made.url,
                    at: made.generatedAt,
                    upToDate: true,
                    isProfileResume: made.isProfileResume,
                  },
                }
              : made.isProfileResume && d.pdf
                ? { ...d, pdf: { ...d.pdf, isProfileResume: false } }
                : d,
          ),
        );
        setPreviewNonce((n) => n + 1);
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      }
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'PAYMENT_REQUIRED') {
        const named = (err.details as { premiumFeatures?: PremiumFeature[] } | undefined)
          ?.premiumFeatures;
        setPremiumDialog(named?.length ? named : premiumUsed);
      } else {
        showToast.error(err.message || 'The PDF couldn’t be made. Please try again.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const useFreeOptions = () => {
    apply(withoutPremium(draft, initial));
    setPremiumDialog(null);
    showToast.success('Switched to free options. Everything else stays as you set it.');
  };

  const useAsProfile = async () => {
    setUsingAsProfile(true);
    try {
      await candidateService.useGeneratedResume(activeId);
      setDesigns((list) =>
        list.map((d) =>
          d.pdf ? { ...d, pdf: { ...d.pdf, isProfileResume: d.id === activeId } } : d,
        ),
      );
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      showToast.success('This is your profile resume now.');
    } catch (e) {
      showToast.error((e as ApiError).message || 'That didn’t work. Please try again.');
    } finally {
      setUsingAsProfile(false);
    }
  };

  const downloadText = async () => {
    try {
      await flushSave();
      const text = await resumeBuilderService.plainText(activeId);
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `${(initial.profile.name || 'resume').replace(/\s+/g, '-')}-resume.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) {
      showToast.error((e as ApiError).message || 'The text couldn’t be downloaded.');
    }
  };

  // A check is put right on the profile page: the design is saved first
  const goToCheck = async (check: ResumeCheck) => {
    setCheckupOpen(false);
    if (!(await flushSave())) {
      showToast.error('Your latest change couldn’t be saved yet. Please try again in a moment.');
      return;
    }
    const params = new URLSearchParams({ section: check.section });
    if (check.focus) params.set('focus', check.focus);
    router.push(`${ROUTES.CANDIDATE.PROFILE}?${params.toString()}`);
  };

  const saveLabel =
    saveState === 'saving'
      ? 'Saving…'
      : saveState === 'error'
        ? 'Not saved'
        : dirty
          ? 'Unsaved changes'
          : 'All changes saved';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ResumeFontFaces />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={`${ROUTES.CANDIDATE.PROFILE}?section=resume`}
            className="flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg)]"
            aria-label="Back to your resume"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--text)] sm:text-xl">
              <FileUser className="text-primary h-5 w-5 flex-none" aria-hidden="true" /> Resume
              Builder
            </h1>
            <p className="hidden text-xs text-[var(--text-muted)] sm:block">
              Your profile, laid out your way. Changes save as you go.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <VersionMenu
            designs={designs}
            activeId={activeId}
            limit={limit}
            isPremium={isPremium}
            busy={busy}
            onSwitch={switchTo}
            onDuplicate={duplicate}
            onRename={rename}
            onMakeDefault={makeDefault}
            onDelete={remove}
          />
          {pdfNow?.upToDate === false && (
            <Tooltip
              content={`This version’s PDF was made on ${dayOf(pdfNow.at)}, before your latest changes to it or your profile. ${
                pdfNow.isProfileResume
                  ? 'It’s your profile resume: employers get that one until you download a new PDF.'
                  : 'Download PDF makes a new one.'
              }`}
            >
              <span
                tabIndex={0}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 text-xs font-medium text-amber-900"
              >
                <CircleAlert className="h-3.5 w-3.5 flex-none text-amber-700" aria-hidden="true" />
                PDF out of date
              </span>
            </Tooltip>
          )}
          <span
            className={cn(
              'hidden text-xs sm:inline',
              saveState === 'error' ? 'text-error' : 'text-[var(--text-muted)]',
            )}
            aria-live="polite"
          >
            {saveLabel}
            {saveState === 'error' && (
              <button
                type="button"
                onClick={() => void flushSave()}
                className="text-primary ml-1 cursor-pointer font-semibold hover:underline"
              >
                Retry
              </button>
            )}
          </span>
          <div className="flex items-center">
            <Tooltip content="Undo (Ctrl+Z)">
              <button
                type="button"
                onClick={undo}
                disabled={!history.past.length}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg)] disabled:cursor-default disabled:opacity-40"
                aria-label="Undo"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip content="Redo (Ctrl+Shift+Z)">
              <button
                type="button"
                onClick={redo}
                disabled={!history.future.length}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg)] disabled:cursor-default disabled:opacity-40"
                aria-label="Redo"
              >
                <Redo2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
          <CheckupButton checkup={checkup} onClick={() => setCheckupOpen(true)} />
          <Button
            variant="outline"
            size="sm"
            onClick={downloadText}
            leftIcon={<FileText className="h-4 w-4" />}
            tooltip="Your resume as plain text, for forms that ask you to paste it"
            className="hidden sm:inline-flex"
          >
            .txt
          </Button>
          <Button
            size="sm"
            onClick={generate}
            isLoading={generating}
            disabled={!checkup.canGenerate}
            leftIcon={locked ? <Crown className="h-4 w-4" /> : <FileUser className="h-4 w-4" />}
            tooltip={
              locked
                ? 'This design uses Premium options'
                : 'Make the PDF and save it as your generated resume'
            }
            className="hidden xl:inline-flex"
          >
            {generating ? 'Making PDF…' : 'Download PDF'}
          </Button>
        </div>
      </div>

      {/* What the PDF still needs from the profile */}
      {!checkup.canGenerate && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="flex min-w-0 items-center gap-2">
            <CircleAlert className="h-4 w-4 flex-none text-amber-700" aria-hidden="true" />
            <span className="min-w-0">{checkup.needs}</span>
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCheckupOpen(true)}
            className="flex-none"
          >
            What to add
          </Button>
        </div>
      )}

      {/* Premium choices in the design, without Premium */}
      {locked && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span className="flex min-w-0 items-center gap-2">
            <Crown
              className="h-4 w-4 flex-none text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="font-semibold">Premium preview:</span>{' '}
              {premiumUsed.map((f) => initial.premiumFeatureLabels[f]).join(', ')}
            </span>
          </span>
          <span className="flex flex-none gap-2">
            {versionLocked ? (
              <Button size="sm" variant="outline" onClick={() => void makeDefault()}>
                Make it my default
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={useFreeOptions}>
                Use free options
              </Button>
            )}
            <Button size="sm" onClick={openUpgrade} leftIcon={<Crown className="h-3.5 w-3.5" />}>
              Upgrade
            </Button>
          </span>
        </div>
      )}

      {/* Panel and preview */}
      <div className="mt-3 flex min-h-0 flex-1 gap-4 lg:gap-5">
        <aside
          className={cn(
            'flex min-h-0 w-full flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] xl:w-[400px] xl:flex-none 2xl:w-[440px]',
            mobileView !== 'edit' && 'max-xl:hidden',
          )}
          aria-label="Design your resume"
        >
          <div className="flex-none border-b border-[var(--border)] px-2 pt-1">
            <Tabs
              ariaLabel="Resume builder"
              tabs={[
                { key: 'template', label: 'Template' },
                { key: 'design', label: 'Design' },
                { key: 'sections', label: 'Sections' },
                { key: 'details', label: 'Details' },
              ]}
              activeTab={tab}
              onChange={(key) => setTab(key as Tab)}
            />
          </div>
          <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {tab === 'template' && (
              <TemplateTab
                templates={initial.templates}
                selected={draft.templateId}
                isPremium={isPremium}
                mode={galleryMode}
                onModeChange={setGalleryMode}
                previews={galleryMode === 'mine' ? gallery : samples?.data}
                loading={galleryMode === 'mine' ? galleryLoading : samplesLoading}
                onSelect={(templateId) => update((d) => ({ ...d, templateId }))}
                fresher={checkup.fresher}
              />
            )}
            {tab === 'design' && (
              <DesignTab
                data={initial}
                draft={draft}
                template={template}
                isPremium={isPremium}
                update={update}
                pages={pages}
                fit={{
                  fitting,
                  overflow: fitOverflow,
                  notes: preview?.fit?.notes ?? [],
                  current: preview?.fit?.step === draft.fit,
                }}
                onFitOnePage={makeOnePage}
              />
            )}
            {/* A fresher's first resume, guided (STAGE-FEATURES F4) */}
            {tab === 'sections' && checkup.fresher && <FirstResumeGuide />}
            {tab === 'sections' && (
              <SectionsTab
                data={initial}
                draft={draft}
                template={template}
                outline={preview?.outline.sections ?? null}
                isPremium={isPremium}
                update={update}
              />
            )}
            {tab === 'details' && (
              <DetailsTab
                data={initial}
                draft={draft}
                template={template}
                isPremium={isPremium}
                update={update}
              />
            )}
          </div>
        </aside>

        <section
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col',
            mobileView !== 'preview' && 'max-xl:hidden',
          )}
          aria-label="Live preview"
        >
          <LivePreview
            html={preview?.html ?? null}
            image={preview?.image ?? null}
            page={preview?.page ?? null}
            locked={locked}
            updating={previewUpdating}
            failed={previewFailed}
            notice={previewNotice}
            onRetry={() => setPreviewNonce((n) => n + 1)}
            onMeasured={onMeasured}
          />
        </section>
      </div>

      {/* Phones and tablets: switch between the panel and the preview */}
      <div className="mt-3 flex flex-none items-center gap-2 xl:hidden">
        <div className="flex flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1">
          <button
            type="button"
            onClick={() => setMobileView('edit')}
            aria-pressed={mobileView === 'edit'}
            className={cn(
              'flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm font-medium',
              mobileView === 'edit' ? 'bg-primary text-white' : 'text-[var(--text-secondary)]',
            )}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Design
          </button>
          <button
            type="button"
            onClick={() => setMobileView('preview')}
            aria-pressed={mobileView === 'preview'}
            className={cn(
              'flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm font-medium',
              mobileView === 'preview' ? 'bg-primary text-white' : 'text-[var(--text-secondary)]',
            )}
          >
            <Eye className="h-4 w-4" aria-hidden="true" /> Preview
          </button>
        </div>
        <Button
          onClick={generate}
          isLoading={generating}
          disabled={!checkup.canGenerate}
          leftIcon={locked ? <Crown className="h-4 w-4" /> : <FileUser className="h-4 w-4" />}
        >
          PDF
        </Button>
      </div>

      <Modal
        isOpen={checkupOpen}
        onClose={() => setCheckupOpen(false)}
        title="Resume checkup"
        size="md"
        trackOpen="resume-checkup"
      >
        <ResumeCheckup checkup={checkup} onGo={(check) => void goToCheck(check)} heading={false} />
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          Each step opens your profile. Your design is saved, and the builder shows the change when
          you come back.
        </p>
      </Modal>

      {premiumDialog && (
        <PremiumNeededDialog
          features={premiumDialog}
          labels={initial.premiumFeatureLabels}
          onClose={() => setPremiumDialog(null)}
          onUseFree={useFreeOptions}
          onMakeDefault={
            premiumDialog.includes('versions')
              ? () => {
                  setPremiumDialog(null);
                  void makeDefault();
                }
              : undefined
          }
          onUpgrade={() => {
            setPremiumDialog(null);
            openUpgrade();
          }}
        />
      )}
      {generated && (
        <GeneratedDialog
          designId={generated.designId}
          fileName={`${(initial.profile.name || 'resume').replace(/\s+/g, '-')}-resume.pdf`}
          isProfileResume={active?.pdf?.isProfileResume ?? false}
          usingAsProfile={usingAsProfile}
          onUseAsProfile={useAsProfile}
          onDownloadText={downloadText}
          onClose={() => setGenerated(null)}
        />
      )}
      {upgrade.modal}
    </div>
  );
}
