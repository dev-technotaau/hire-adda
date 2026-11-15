'use client';

import { Plus, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import DatePicker from '@/components/ui/DatePicker';
import { LIFECYCLE_STAGES } from '@/lib/wa-lifecycle';
import { SCORE_OPERATORS, fieldOperators } from '@/lib/wa-contact-fields';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaContactField, WaSegmentRule } from '@/types/whatsapp';

/**
 * The advanced half of an audience filter.
 *
 * Targeting used to be "any of these tags" plus an opt-in status, and nothing
 * else on WaContact was reachable: an operator could not ask for "tagged mumbai
 * AND premium", "messaged us in the last 30 days", "did not reply to the Diwali
 * campaign", or an imported column — so every non-trivial audience had to be
 * assembled outside the product and pasted back in as a phone list.
 *
 * One row per rule, compiled server-side by `segmentContactWhere`. The field
 * catalogue below is deliberately the same list the backend compiles, so a row
 * that can be built here is a row that narrows the audience.
 *
 * Contact fields are rules on `attr.<key>` like any imported column, with the
 * operators their type has (a number's "more than", a date's "in the next 7
 * days"); the lifecycle stage is `attr.lifecycle`; the lead score is `score`.
 */

/** Field options, grouped the way an operator thinks about them. */
const BASE_FIELD_OPTIONS = [
  { value: 'tags', label: 'Tags' },
  { value: 'optInStatus', label: 'Opt-in status' },
  { value: 'optInSource', label: 'Opt-in source' },
  { value: 'lastInboundAt', label: 'Last message from them' },
  { value: 'lastOutboundAt', label: 'Last message we sent' },
  { value: 'lastMarketingAt', label: 'Last marketing message' },
  { value: 'lifecycle', label: 'Lifecycle stage' },
  { value: 'score', label: 'Lead score' },
  { value: 'attr', label: 'Imported column' },
  { value: 'campaign', label: 'Campaign engagement' },
];

const TAG_OPS = [
  { value: 'any', label: 'has any of' },
  { value: 'all', label: 'has all of' },
  { value: 'none', label: 'has none of' },
];
const STATUS_OPS = [
  { value: 'equals', label: 'is' },
  { value: 'not', label: 'is not' },
];
const SOURCE_OPS = [
  { value: 'equals', label: 'is' },
  { value: 'contains', label: 'contains' },
];
const DATE_OPS = [
  { value: 'within', label: 'in the last (days)' },
  { value: 'notWithin', label: 'not in the last (days)' },
  { value: 'exists', label: 'ever happened' },
  { value: 'notExists', label: 'never happened' },
];
const ATTR_OPS = [
  { value: 'equals', label: 'is' },
  { value: 'not', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'exists', label: 'is set' },
  { value: 'notExists', label: 'is not set' },
];
const LIFECYCLE_OPS = [
  { value: 'equals', label: 'is' },
  { value: 'not', label: 'is not' },
  { value: 'exists', label: 'is set' },
  { value: 'notExists', label: 'is not set' },
];
const CAMPAIGN_OPS = [
  { value: 'received', label: 'received' },
  { value: 'notReceived', label: 'did not receive' },
  { value: 'replied', label: 'replied to' },
  { value: 'notReplied', label: 'did not reply to' },
  { value: 'clicked', label: 'clicked a link in' },
  { value: 'notClicked', label: 'did not click in' },
];

const OPT_IN_VALUES = [
  { value: 'OPTED_IN', label: 'Opted in' },
  { value: 'OPTED_OUT', label: 'Opted out' },
  { value: 'UNKNOWN', label: 'Unknown' },
];

/** Operators that take no value */
const NO_VALUE = new Set(['exists', 'notExists', 'isTrue', 'isFalse']);

/**
 * Which field family a rule belongs to: `attr.lifecycle` is the stage, an
 * `attr.<key>` with a contact field is that field, any other `attr.` an
 * imported column.
 */
function familyOf(field: string, fields: Map<string, WaContactField>): string {
  if (field === 'attr.lifecycle') return 'lifecycle';
  if (field.startsWith('attr.') && fields.has(field.slice(5))) return 'field';
  if (field.startsWith('attr.') || field === 'attr') return 'attr';
  return field;
}

function operatorsFor(family: string, field: WaContactField | undefined) {
  if (family === 'tags') return TAG_OPS;
  if (family === 'optInStatus') return STATUS_OPS;
  if (family === 'optInSource') return SOURCE_OPS;
  if (family === 'attr') return ATTR_OPS;
  if (family === 'lifecycle') return LIFECYCLE_OPS;
  if (family === 'score') return SCORE_OPERATORS;
  if (family === 'field' && field) return fieldOperators(field.type);
  if (family === 'campaign') return CAMPAIGN_OPS;
  return DATE_OPS;
}

export interface SegmentRulesBuilderProps {
  rules: WaSegmentRule[];
  /** How the rows combine. 'and' narrows, 'or' widens. */
  op: 'and' | 'or';
  onChange: (rules: WaSegmentRule[]) => void;
  onOpChange: (op: 'and' | 'or') => void;
  /** Campaigns offered by the engagement rule; empty hides nothing, it just has no options. */
  campaignOptions?: Array<{ value: string; label: string }>;
}

export default function SegmentRulesBuilder({
  rules,
  op,
  onChange,
  onOpChange,
  campaignOptions = [],
}: SegmentRulesBuilderProps) {
  const { data: fieldsData } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
  });
  const fieldList = fieldsData?.data ?? [];
  const fields = new Map(fieldList.map((f) => [f.key, f]));
  const fieldOptions = fieldList.length
    ? [
        ...BASE_FIELD_OPTIONS.slice(0, 8),
        { value: 'field', label: 'Contact field' },
        ...BASE_FIELD_OPTIONS.slice(8),
      ]
    : BASE_FIELD_OPTIONS;

  const update = (index: number, patch: Partial<WaSegmentRule>) =>
    onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const add = () => onChange([...rules, { field: 'tags', operator: 'all', value: [] }]);
  const remove = (index: number) => onChange(rules.filter((_, i) => i !== index));

  /** A new family for a row: its field, first operator and an empty value */
  const startFamily = (index: number, family: string) => {
    if (family === 'field') {
      const first = fieldList[0];
      if (!first) return;
      update(index, {
        field: `attr.${first.key}`,
        operator: fieldOperators(first.type)[0].value,
        value: first.type === 'SELECT' ? [] : '',
      });
      return;
    }
    const field = family === 'attr' ? 'attr.' : family === 'lifecycle' ? 'attr.lifecycle' : family;
    update(index, {
      field,
      operator: operatorsFor(family, undefined)[0].value,
      value: family === 'tags' ? [] : '',
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-[var(--text)]">Advanced rules</p>
          <p className="text-xs text-[var(--text-muted)]">
            Target on tags, contact fields, imported columns, lead score, recency and past-campaign
            behaviour.
          </p>
        </div>
        {rules.length > 1 && (
          <div className="w-40">
            <Select
              options={[
                { value: 'and', label: 'Match ALL rules' },
                { value: 'or', label: 'Match ANY rule' },
              ]}
              value={op}
              onChange={(v) => onOpChange(v === 'or' ? 'or' : 'and')}
              clearable={false}
            />
          </div>
        )}
      </div>

      {rules.map((rule, i) => {
        const family = familyOf(rule.field, fields);
        const field = family === 'field' ? fields.get(rule.field.slice(5)) : undefined;
        const ops = operatorsFor(family, field);
        const needsValue = !NO_VALUE.has(rule.operator);
        return (
          <div
            key={i}
            className="flex flex-wrap items-end gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2"
          >
            <div className="min-w-[9rem] flex-1">
              <Select
                options={fieldOptions}
                value={family}
                onChange={(v) => startFamily(i, v)}
                clearable={false}
              />
            </div>

            {/* An imported column needs its own name — `attr.city` is the field. */}
            {family === 'attr' && (
              <div className="min-w-[7rem] flex-1">
                <Input
                  value={rule.field.slice(5)}
                  onChange={(e) => update(i, { field: `attr.${e.target.value.trim()}` })}
                  placeholder="city"
                />
              </div>
            )}

            {/* A contact field: which one (its type decides the operators) */}
            {family === 'field' && (
              <div className="min-w-[8rem] flex-1">
                <Select
                  options={fieldList.map((f) => ({ value: f.key, label: f.label }))}
                  value={rule.field.slice(5)}
                  onChange={(key) => {
                    const f = fields.get(key);
                    if (!f) return;
                    update(i, {
                      field: `attr.${key}`,
                      operator: fieldOperators(f.type)[0].value,
                      value: f.type === 'SELECT' ? [] : '',
                    });
                  }}
                  searchable={fieldList.length > 6}
                  clearable={false}
                />
              </div>
            )}

            <div className="min-w-[9rem] flex-1">
              <Select
                options={ops.map((o) => ({ value: o.value, label: o.label }))}
                value={rule.operator}
                onChange={(v) => update(i, { operator: v })}
                clearable={false}
              />
            </div>

            {needsValue && (
              <div className="min-w-[9rem] flex-1">
                <RuleValue
                  family={family}
                  field={field}
                  rule={rule}
                  campaignOptions={campaignOptions}
                  onValue={(value) => update(i, { value })}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => remove(i)}
              aria-label={`Remove rule ${i + 1}`}
              className="mb-1 rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}

      <Button variant="outline" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={add}>
        Add rule
      </Button>
    </div>
  );
}

/** The value box a rule needs: its type's own control */
function RuleValue({
  family,
  field,
  rule,
  campaignOptions,
  onValue,
}: {
  family: string;
  field: WaContactField | undefined;
  rule: WaSegmentRule;
  campaignOptions: Array<{ value: string; label: string }>;
  onValue: (value: WaSegmentRule['value']) => void;
}) {
  const text = Array.isArray(rule.value) ? rule.value.join(', ') : String(rule.value ?? '');

  if (family === 'tags') {
    return (
      <Input
        value={text}
        onChange={(e) =>
          onValue(
            e.target.value
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          )
        }
        placeholder="mumbai, premium"
      />
    );
  }
  if (family === 'optInStatus') {
    return <Select options={OPT_IN_VALUES} value={text} onChange={onValue} clearable={false} />;
  }
  if (family === 'campaign') {
    return (
      <Select
        options={campaignOptions}
        value={text}
        onChange={onValue}
        searchable={campaignOptions.length > 6}
        placeholder={campaignOptions.length ? 'Pick a campaign' : 'No campaigns yet'}
        clearable={false}
      />
    );
  }
  if (family === 'lifecycle') {
    return (
      <Select
        options={LIFECYCLE_STAGES.map((s) => ({ value: s.value, label: s.label }))}
        value={text}
        onChange={onValue}
        clearable={false}
        placeholder="Pick a stage"
      />
    );
  }
  if (family === 'score') {
    return (
      <Input
        type="number"
        value={text}
        onChange={(e) => onValue(e.target.value)}
        placeholder="50"
      />
    );
  }
  if (family === 'field' && field) {
    const days = rule.operator === 'withinLastDays' || rule.operator === 'withinNextDays';
    if (field.type === 'SELECT') {
      return (
        <Select
          multiple
          options={field.options.map((o) => ({ value: o, label: o }))}
          value={Array.isArray(rule.value) ? rule.value.map(String) : []}
          onChange={(v) => onValue(v)}
          placeholder="Pick choices"
        />
      );
    }
    if (field.type === 'DATE' && !days) {
      return <DatePicker value={text} onChange={(v) => onValue(v)} placeholder="Pick a date" />;
    }
    if (field.type === 'NUMBER' || days) {
      return (
        <Input
          type="number"
          min={days ? 1 : undefined}
          value={text}
          onChange={(e) => onValue(e.target.value)}
          placeholder={days ? '7' : '10'}
        />
      );
    }
    return <Input value={text} onChange={(e) => onValue(e.target.value)} />;
  }
  if (family === 'attr' || family === 'optInSource') {
    return (
      <Input
        value={text}
        onChange={(e) => onValue(e.target.value)}
        placeholder={family === 'attr' ? 'Mumbai' : 'form'}
      />
    );
  }
  return (
    <Input
      type="number"
      min={1}
      value={text}
      onChange={(e) => onValue(e.target.value)}
      placeholder="30"
    />
  );
}

/**
 * Drop rows the operator started and never finished.
 *
 * A half-filled row must narrow NOTHING — the backend already ignores it, and
 * sending it anyway would leave the saved filter carrying a condition that reads
 * as active in the editor but does nothing to the audience.
 */
export function usableRules(rules: WaSegmentRule[]): WaSegmentRule[] {
  return rules.filter((r) => {
    if (!r.field || r.field === 'attr.' || !r.operator) return false;
    if (NO_VALUE.has(r.operator)) return true;
    if (Array.isArray(r.value)) return r.value.length > 0;
    return String(r.value ?? '').trim() !== '';
  });
}
