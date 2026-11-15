'use client';

import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info, SearchCheck, Upload } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import Textarea from '@/components/ui/Textarea';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import FlowBuilder from '@/components/super-admin/whatsapp/FlowBuilder';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  buildFlowJson,
  builderProblems,
  checkFlowJson,
  designText,
  isInput,
  metaProblemsByScreen,
  parseFlowJson,
  readDesignText,
  starterModel,
  type BuilderProblem,
  type FlowModel,
} from '@/lib/wa-flow-json';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaFlow, WaFlowDesign } from '@/types/whatsapp';

type Tab = 'builder' | 'json';

/**
 * Escape belongs to whatever is open above the editor: a confirm dialog, a
 * calendar, a menu. Every dialog here listens on the document, so without this
 * a calendar's Escape would close the editor and its work too. "Above" is
 * after the editor's own dialog in the page: those open later, portalled to
 * the end of <body> (the dashboard's drawer, always in the page, comes before).
 */
function somethingAbove(own: Element | null): boolean {
  if (!own) return false;
  return Array.from(
    document.querySelectorAll('[role="dialog"], [data-floating-layer], [role="listbox"]'),
  ).some(
    (el) =>
      el !== own &&
      !own.contains(el) &&
      (own.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
}

/** Why a design can't change here, in a sentence */
function readOnlyReason(design: WaFlowDesign): string {
  if (design.dataSource) {
    return "A ready-made form's design comes with the code that answers it, so it is shown here, not edited. On a draft, “Upload design again” brings it up to date.";
  }
  if (design.status !== 'DRAFT') {
    return 'Meta keeps a published flow’s design as it is. To change it, duplicate the flow as a new draft, edit and publish that, then deprecate this one.';
  }
  return 'This design can’t be changed here.';
}

/** Meta's report on an uploaded design, screen by screen */
function MetaReport({
  errors,
  design,
  onScreen,
  onLine,
}: {
  errors: unknown;
  design: unknown;
  /** Open that screen in the builder (when it is one) */
  onScreen?: (screenId: string) => void;
  /** Show that line in the JSON (when its lines are the uploaded ones) */
  onLine?: (line: number) => void;
}) {
  const groups = metaProblemsByScreen(errors, design);
  const count = groups.reduce((n, g) => n + g.problems.length, 0);
  if (count === 0) return null;
  return (
    <section
      aria-label="Meta's report"
      className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900"
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        Meta found {count === 1 ? '1 problem' : `${count} problems`} in the uploaded design
      </p>
      <p className="mt-0.5 text-xs">
        It stays a draft that can&apos;t be published until they are fixed.
      </p>
      <div className="mt-2 space-y-2">
        {groups.map((g) => (
          <div key={g.screen ?? '(design)'}>
            <p className="text-xs font-semibold">
              {g.screen === null ? (
                'The design as a whole'
              ) : onScreen ? (
                <button
                  type="button"
                  onClick={() => onScreen(g.screen!)}
                  className="font-semibold underline-offset-2 hover:underline"
                >
                  Screen {g.screen}
                </button>
              ) : (
                `Screen ${g.screen}`
              )}
            </p>
            <ul className="mt-0.5 space-y-1">
              {g.problems.map((p, i) => (
                <li key={i} className="text-xs">
                  {p.message}
                  {(p.where || p.line !== null) && (
                    <span className="block text-[11px] text-amber-800/80">
                      {p.where}
                      {p.where && p.line !== null ? ' · ' : ''}
                      {p.line !== null &&
                        (onLine ? (
                          <button
                            type="button"
                            onClick={() => onLine(p.line!)}
                            className="underline-offset-2 hover:underline"
                          >
                            line {p.line}
                          </button>
                        ) : (
                          `line ${p.line}`
                        ))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The builder's and the checker's problems, before anything goes up */
function CheckList({
  builder,
  design,
  screenTitle,
  onScreen,
}: {
  builder: BuilderProblem[];
  design: string[];
  screenTitle: (key: string) => string;
  onScreen: (key: string) => void;
}) {
  const count = builder.length + design.length;
  if (count === 0) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-emerald-700">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        No problems found. Meta checks again when it is uploaded.
      </p>
    );
  }
  return (
    <section
      aria-label="Problems to fix before upload"
      className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900"
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {count === 1 ? '1 thing to fix' : `${count} things to fix`} before upload
      </p>
      <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-y-auto text-xs">
        {builder.map((p, i) => (
          <li key={`b${i}`}>
            {p.screenKey ? (
              <button
                type="button"
                onClick={() => onScreen(p.screenKey!)}
                className="text-left underline-offset-2 hover:underline"
              >
                <span className="font-semibold">{screenTitle(p.screenKey)}:</span> {p.message}
              </button>
            ) : (
              p.message
            )}
          </li>
        ))}
        {design.map((p, i) => (
          <li key={`d${i}`}>{p}</li>
        ))}
      </ul>
    </section>
  );
}

function EditorBody({
  flow,
  design,
  onClose,
}: {
  flow: WaFlow;
  design: WaFlowDesign;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const readOnly = !design.editable;
  const [opened] = useState(() => {
    if (design.flowJson === null || design.flowJson === undefined) {
      return { model: starterModel(), note: null as string | null };
    }
    const parsed = parseFlowJson(design.flowJson);
    return parsed.ok
      ? { model: parsed.model, note: null }
      : { model: null, note: `The builder can't open this design: ${parsed.reason}.` };
  });
  const [tab, setTab] = useState<Tab>(opened.model ? 'builder' : 'json');
  const [model, setModel] = useState<FlowModel | null>(opened.model);
  const [builderNote, setBuilderNote] = useState<string | null>(opened.note);
  const [jsonText, setJsonText] = useState(() =>
    designText(design.flowJson ?? buildFlowJson(opened.model ?? starterModel())),
  );
  const [selectedKey, setSelectedKey] = useState(opened.model?.screens[0]?.key ?? '');
  // Choice lists a choice question may read from our endpoint
  const { data: listsData } = useQuery({
    queryKey: ['wa-flow-lists'],
    queryFn: () => svc.listFlowChoiceLists(),
  });
  const choiceLists = (listsData?.data ?? []).map((l) => ({
    key: l.key,
    name: l.name,
    count: l.items.length,
  }));
  // Meta's report, and the design it is about (its screens and lines)
  const [report, setReport] = useState<{ errors: unknown; design: unknown }>({
    errors: design.validationErrors,
    design: design.flowJson,
  });
  const [dirty, setDirty] = useState(false);
  const jsonRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // What would go up now, and what the checks say about it
  const current = useMemo(() => {
    if (tab === 'builder' && model) {
      const built = buildFlowJson(model);
      return {
        design: built as unknown,
        jsonError: null as string | null,
        builder: builderProblems(model),
        checks: checkFlowJson(built),
      };
    }
    const read = readDesignText(jsonText);
    return read.ok
      ? { design: read.value, jsonError: null, builder: [], checks: checkFlowJson(read.value) }
      : { design: null, jsonError: read.error, builder: [], checks: [] };
  }, [tab, model, jsonText]);

  const editModel = (next: FlowModel) => {
    setModel(next);
    setDirty(true);
  };

  const switchTab = (next: string) => {
    if (next === tab) return;
    if (next === 'json') {
      if (model) setJsonText(designText(buildFlowJson(model)));
      setTab('json');
      return;
    }
    const read = readDesignText(jsonText);
    if (!read.ok) {
      showToast.error(`Fix the JSON first: ${read.error}`);
      return;
    }
    const parsed = parseFlowJson(read.value);
    if (!parsed.ok) {
      setBuilderNote(`The builder can't open this design: ${parsed.reason}.`);
      showToast.warning('This design stays in the JSON editor');
      return;
    }
    setModel(parsed.model);
    setSelectedKey(parsed.model.screens[0]?.key ?? '');
    setBuilderNote(null);
    setTab('builder');
  };

  const selectScreenById = (screenId: string) => {
    const screen = model?.screens.find((s) => s.id === screenId);
    if (screen && tab === 'builder') setSelectedKey(screen.key);
  };

  /** Select a line of the JSON: Meta's report counts lines of the uploaded text */
  const goToLine = (line: number) => {
    const el = jsonRef.current;
    if (!el) return;
    const lines = el.value.split('\n');
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    el.focus();
    el.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    const height = parseFloat(getComputedStyle(el).lineHeight) || 16;
    el.scrollTop = Math.max(0, (line - 4) * height);
  };

  const upload = useMutation({
    mutationFn: (value: unknown) => svc.updateFlowJson(flow.id, value),
    onSuccess: (r, value) => {
      const errors = r.data?.validationErrors;
      setReport({ errors, design: value });
      setDirty(false);
      // The editor's lines now match the uploaded text, so Meta's line numbers do too
      if (tab === 'json') setJsonText(designText(value));
      void qc.invalidateQueries({ queryKey: ['wa-flows'] });
      if (Array.isArray(errors) && errors.length > 0) {
        showToast.warning(
          `Uploaded, but Meta found ${errors.length === 1 ? 'a problem' : `${errors.length} problems`}: see the list`,
        );
      } else {
        showToast.success('Design uploaded. Meta found no problems');
        onClose();
      }
    },
    onError: (e) => showToast.error(errorMessage(e, 'The design could not be uploaded')),
  });

  const runUpload = async () => {
    if (current.jsonError || current.design === null) {
      showToast.error(`That is not valid JSON: ${current.jsonError ?? ''}`);
      return;
    }
    if (current.builder.length > 0) {
      showToast.error('Fix the problems listed first');
      return;
    }
    if (current.checks.length > 0) {
      const ok = await confirmDialog({
        title: 'Upload with these problems?',
        message: `Our check found ${current.checks.length === 1 ? 'a problem' : `${current.checks.length} problems`} Meta is likely to report too. Upload anyway? It stays a draft until they are fixed.`,
        confirmLabel: 'Upload anyway',
        variant: 'warning',
      });
      if (!ok) return;
    }
    upload.mutate(current.design);
  };

  const runCheck = () => {
    const n = current.builder.length + current.checks.length + (current.jsonError ? 1 : 0);
    if (n === 0) showToast.success('No problems found. Meta checks again on upload');
    else
      showToast.warning(
        n === 1 ? '1 thing to fix: see the list' : `${n} things to fix: see the list`,
      );
  };

  const requestClose = async () => {
    if (somethingAbove(bodyRef.current?.closest('[role="dialog"]') ?? null)) return;
    if (dirty && !readOnly) {
      const discard = await confirmDialog({
        title: 'Discard your changes?',
        message: 'The design has changes that are not uploaded.',
        confirmLabel: 'Discard',
        variant: 'warning',
      });
      if (!discard) return;
    }
    onClose();
  };

  const questions = model ? model.screens.flatMap((s) => s.fields.filter(isInput)).length : 0;
  const screenTitle = (key: string) => {
    const s = model?.screens.find((x) => x.key === key);
    return s ? s.title || s.id : 'Screen';
  };
  // Line numbers point at the uploaded text: only while the editor shows it
  const linesMatch = tab === 'json' && !dirty && report.design !== null;

  return (
    <Modal
      isOpen
      onClose={() => void requestClose()}
      title={`Design: ${flow.name}`}
      size="full"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-muted)]">
            {tab === 'builder' && model
              ? `${model.screens.length} screen(s), ${questions} question(s), Flow JSON 7.0`
              : 'Flow JSON'}
            {dirty && ' · not uploaded yet'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => void requestClose()}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly && (
              <>
                <Button
                  variant="secondary"
                  leftIcon={<SearchCheck className="h-4 w-4" />}
                  onClick={runCheck}
                >
                  Check
                </Button>
                <Button
                  leftIcon={<Upload className="h-4 w-4" />}
                  isLoading={upload.isPending}
                  disabled={upload.isPending || current.builder.length > 0}
                  onClick={() => void runUpload()}
                >
                  Upload to Meta
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div ref={bodyRef} className="space-y-3">
        {readOnly && (
          <p className="flex items-start gap-1.5 rounded-lg bg-[var(--bg-secondary)] p-2.5 text-xs text-[var(--text-secondary)]">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {readOnlyReason(design)}
          </p>
        )}
        {design.endpointUri && !design.dataSource && (
          <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Its screens can ask the data endpoint {design.endpointUri} between them: a design that
            does is edited as JSON.
          </p>
        )}
        <MetaReport
          errors={report.errors}
          design={report.design}
          onScreen={tab === 'builder' ? selectScreenById : undefined}
          onLine={linesMatch ? goToLine : undefined}
        />
        {!readOnly &&
          (current.jsonError ? (
            <p className="flex items-start gap-1.5 rounded-lg bg-red-50 p-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              That is not valid JSON: {current.jsonError}
            </p>
          ) : (
            <CheckList
              builder={current.builder}
              design={current.checks}
              screenTitle={screenTitle}
              onScreen={setSelectedKey}
            />
          ))}

        <Tabs
          tabs={[
            { key: 'builder', label: 'Builder' },
            { key: 'json', label: 'JSON' },
          ]}
          activeTab={tab}
          onChange={switchTab}
        >
          <div className="pt-3">
            {tab === 'builder' && model ? (
              <FlowBuilder
                model={model}
                onChange={editModel}
                problems={current.builder}
                selectedKey={selectedKey}
                onSelect={setSelectedKey}
                readOnly={readOnly}
                choiceLists={choiceLists}
              />
            ) : (
              <>
                {builderNote && (
                  <p className="mb-2 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                    <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {builderNote}
                  </p>
                )}
                <Textarea
                  ref={jsonRef}
                  id={`flow-json-${flow.id}`}
                  aria-label="Flow JSON"
                  className={cn(
                    'font-mono text-xs leading-5',
                    readOnly && 'bg-[var(--bg-secondary)]',
                  )}
                  rows={26}
                  spellCheck={false}
                  readOnly={readOnly}
                  value={jsonText}
                  onChange={(e) => {
                    setJsonText(e.target.value);
                    setDirty(true);
                  }}
                />
              </>
            )}
          </div>
        </Tabs>
      </div>
    </Modal>
  );
}

/**
 * A flow's design: the visual builder, or the Flow JSON itself, with the checks
 * run before an upload and Meta's report after it, screen by screen. A draft
 * opens as Meta holds it now (it may have been edited in Meta's Flow Builder);
 * a published flow or a ready-made form is shown, not changed.
 */
export default function FlowDesignEditor({ flow, onClose }: { flow: WaFlow; onClose: () => void }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['wa-flow-design', flow.id],
    queryFn: () => svc.getFlowDesign(flow.id),
    // Fresh from Meta each time it opens, and not refetched under the editor
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const design = data?.data;

  if (design) return <EditorBody key={flow.id} flow={flow} design={design} onClose={onClose} />;
  return (
    <Modal isOpen onClose={onClose} title={`Design: ${flow.name}`} size="md">
      {isLoading ? (
        <p className="flex items-center gap-2 py-6 text-sm text-[var(--text-muted)]">
          <Spinner size="sm" /> Opening the design Meta holds…
        </p>
      ) : (
        <div className="space-y-3 py-2">
          <p className="flex items-start gap-1.5 text-sm text-red-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {isError
              ? errorMessage(error, 'The design could not be opened')
              : 'No design came back'}
          </p>
          <Button variant="secondary" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      )}
    </Modal>
  );
}
