'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaKeywordRule } from '@/types/whatsapp';
import { replyContentSummary } from '@/lib/wa-reply-content';
import { DataTable } from '@/components/ui/data-table';
import KeywordRuleModal from './KeywordRuleModal';
import { useTemplatesByIds } from './TemplatePicker';
import { agentNameById, useWaAgents } from './wa-agents';
import Card from '@/components/ui/Card';

const MATCH_TYPE_LABEL: Record<WaKeywordRule['matchType'], string> = {
  exact: 'Exact',
  contains: 'Contains',
  starts: 'Starts with',
  substring: 'Contains (anywhere)',
  regex: 'Regex',
};

/**
 * Keyword auto-responder manager — lists rules with create / edit / toggle /
 * delete. Reply column shows either the free text or the bound template id.
 */
export default function KeywordRulesManager() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<WaKeywordRule | null>(null);
  const [creating, setCreating] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-keyword-rules'],
    queryFn: () => svc.listKeywordRules(),
  });

  // The FAQ layers are evaluated BEFORE these rules and are configured on a
  // different card of this page, so an FAQ trigger keyword shadows a rule on the
  // same word with nothing here to hint at it. Shares the `wa-settings` cache
  // entry the rest of the settings page already fills.
  const { data: settingsData } = useQuery({
    queryKey: ['wa-settings'],
    queryFn: () => svc.getSettings(),
  });
  const settings = settingsData?.data;
  // A disabled FAQ menu shadows nothing, so its trigger list is not a collision.
  const faqTriggers = settings?.faqMenuEnabled ? (settings.faqTriggerKeywords ?? []) : [];
  const rules = [...(data?.data ?? [])].sort((a, b) => b.priority - a.priority);

  // Resolved per referenced id. The names used to come out of the first 100
  // approved templates, so a rule bound to a template past that point showed a
  // raw cuid in the Reply column instead of the template it answers with.
  const lookupTemplate = useTemplatesByIds(rules.map((r) => r.replyTemplateId));
  const { agents } = useWaAgents();
  /** Where a handoff rule sends the conversation, in a line. */
  const handoffSummary = (rule: WaKeywordRule): string =>
    [
      rule.handoffAssignee
        ? `assign ${agentNameById(agents, rule.handoffAssignee) ?? 'a former admin'}`
        : null,
      rule.handoffLabel ? `label ${rule.handoffLabel}` : null,
      rule.handoffStatus ? `status ${rule.handoffStatus}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'no routing configured';

  const templateName = (id: string): string => {
    const t = lookupTemplate(id);
    return t ? `${t.name} (${t.language})` : id;
  };

  const toggleMut = useMutation({
    mutationFn: (rule: WaKeywordRule) =>
      svc.updateKeywordRule(rule.id, { isActive: !rule.isActive }),
    onSuccess: () => {
      showToast.success('Rule updated');
      qc.invalidateQueries({ queryKey: ['wa-keyword-rules'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to update rule')),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteKeywordRule(id),
    onSuccess: () => {
      showToast.success('Rule deleted');
      qc.invalidateQueries({ queryKey: ['wa-keyword-rules'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to delete rule')),
  });

  const handleDelete = async (rule: WaKeywordRule) => {
    const ok = await confirmDialog({
      title: 'Delete rule',
      message: `Delete the "${rule.name}" rule?`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (ok) deleteMut.mutate(rule.id);
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text)]">Keyword auto-responder</h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Reply automatically when an inbound message matches a keyword.
          </p>
        </div>
        <Button
          variant="secondary"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => setCreating(true)}
        >
          New rule
        </Button>
      </div>

      <p className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-muted)]">
        <span className="font-medium text-[var(--text)]">Evaluation order:</span> FAQ menu tap → FAQ
        trigger keywords
        {faqTriggers.length > 0 && <span className="font-mono"> ({faqTriggers.join(', ')})</span>} →
        these rules, highest priority first → welcome message → away message. The first step that
        matches answers, and nothing after it runs.
      </p>

      {/* The shared card, padded like every admin table's: its toolbar sat
        against the border, and the Export button was clipped */}
      <Card padding="sm">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 p-8 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading rules…
          </p>
        )}
        {isError && <p className="p-4 text-center text-sm text-red-600">Failed to load rules.</p>}
        {!isLoading && !isError && rules.length === 0 && (
          <p className="p-8 text-center text-sm text-[var(--text-muted)]">
            No auto-responder rules yet.
          </p>
        )}

        {!isLoading && !isError && rules.length > 0 && (
          <DataTable
            id="sa-wa-keyword-rules"
            data={rules}
            rowKey={(rule) => rule.id}
            exportCsv="whatsapp-keyword-rules"
            searchPlaceholder="Search rules…"
            headRowClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)]"
            rowClassName="border-b border-[var(--border)] last:border-0 hover:bg-[var(--bg-secondary)]"
            columns={[
              {
                id: 'name',
                header: 'Name',
                value: (rule) => rule.name,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5 font-medium text-[var(--text)]',
                cell: (rule) => rule.name,
              },
              {
                id: 'match',
                header: 'Match',
                value: (rule) => rule.match,
                searchText: (rule) => MATCH_TYPE_LABEL[rule.matchType],
                exportValue: (rule) => `${rule.match} (${MATCH_TYPE_LABEL[rule.matchType]})`,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5',
                cell: (rule) => (
                  <>
                    <span className="font-mono text-[var(--text)]">{rule.match}</span>
                    <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                      {MATCH_TYPE_LABEL[rule.matchType]}
                    </span>
                  </>
                ),
              },
              {
                id: 'matchType',
                header: 'Match type',
                type: 'enum',
                filter: true,
                defaultHidden: true,
                value: (rule) => MATCH_TYPE_LABEL[rule.matchType],
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5 text-[var(--text-secondary)]',
                cell: (rule) => MATCH_TYPE_LABEL[rule.matchType],
              },
              {
                id: 'reply',
                header: 'Reply',
                value: (rule) =>
                  rule.action === 'handoff'
                    ? `Hand off: ${handoffSummary(rule)}`
                    : rule.replyTemplateId
                      ? `Template: ${templateName(rule.replyTemplateId)}`
                      : (rule.replyContent ? replyContentSummary(rule.replyContent) : null) ||
                        rule.replyText ||
                        null,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'max-w-[18rem] px-4 py-2.5',
                cell: (rule) =>
                  rule.action === 'handoff' ? (
                    // A handoff routes rather than answers, so showing its
                    // (optional) acknowledgement text alone would read as an
                    // ordinary auto-reply.
                    <div className="space-y-1">
                      <Badge variant="warning">Hand off to a human</Badge>
                      <span className="block text-xs text-[var(--text-muted)]">
                        {handoffSummary(rule)}
                      </span>
                    </div>
                  ) : rule.replyTemplateId ? (
                    <Badge variant="info">Template: {templateName(rule.replyTemplateId)}</Badge>
                  ) : (
                    <span className="line-clamp-2 text-[var(--text-secondary)]">
                      {(rule.replyContent ? replyContentSummary(rule.replyContent) : null) ||
                        rule.replyText ||
                        '—'}
                    </span>
                  ),
              },
              {
                id: 'priority',
                header: 'Priority',
                type: 'number',
                value: (rule) => rule.priority,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5 text-[var(--text-secondary)]',
                cell: (rule) => rule.priority,
              },
              {
                id: 'status',
                header: 'Status',
                type: 'boolean',
                filter: true,
                value: (rule) => rule.isActive,
                exportValue: (rule) => (rule.isActive ? 'Active' : 'Inactive'),
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5',
                cell: (rule) => (
                  <Badge variant={rule.isActive ? 'success' : 'neutral'}>
                    {rule.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                ),
              },
              {
                id: 'actions',
                header: 'Actions',
                pin: 'end',
                headerClassName: 'px-4 py-2.5 text-right font-medium',
                cellClassName: 'px-4 py-2.5',
                cell: (rule) => (
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      tooltip={rule.isActive ? 'Disable' : 'Enable'}
                      isLoading={toggleMut.isPending && toggleMut.variables?.id === rule.id}
                      onClick={() => toggleMut.mutate(rule)}
                    >
                      <Power className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      tooltip="Edit"
                      onClick={() => setEditing(rule)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      tooltip="Delete"
                      isLoading={deleteMut.isPending && deleteMut.variables === rule.id}
                      onClick={() => handleDelete(rule)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      {creating && (
        <KeywordRuleModal
          rule={null}
          faqTriggers={faqTriggers}
          onClose={() => setCreating(false)}
        />
      )}
      {editing && (
        <KeywordRuleModal
          rule={editing}
          faqTriggers={faqTriggers}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
