'use client';

import SuggestionInput from '@/components/onboarding/SuggestionInput';
import DatePicker from '@/components/ui/DatePicker';
import Switch from '@/components/ui/Switch';
import Textarea from '@/components/ui/Textarea';
import { addDays, indiaDay, pickerDate } from '@/lib/community/india-time';
import { Field, Section, useEditorContext, useIssue } from './context';

/**
 * When a post ends and whether it's pinned, and what only staff see: where
 * it came from, and notes (docs/community-feed/PLAN.md 6.2).
 */
export default function OptionsField() {
  const { content, change, setup, readOnly } = useEditorContext();
  const endIssue = useIssue('endsOn');
  const { openDays, archiveDays } = setup.endDates;
  const today = indiaDay();
  const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

  return (
    <>
      <Section title="Options">
        <Field path="endsOn" quiet>
          <DatePicker
            label="Last day (optional)"
            clearable
            value={content.endsOn ?? ''}
            minDate={pickerDate(today)}
            maxDate={pickerDate(addDays(today, 366))}
            error={endIssue}
            helperText={
              content.type === 'REQUIREMENT'
                ? `Without one, it closes ${days(openDays)} after it’s published. Closed posts move to Archive ${days(archiveDays)} later.`
                : 'The post closes at the end of this day. Without one, it stays open.'
            }
            disabled={readOnly}
            onChange={(value) => change({ endsOn: value || null })}
          />
        </Field>
        <Field path="pin">
          <Switch
            label="Pin to the top of the feed"
            description="Up to 3 posts can be pinned at a time."
            checked={content.pin}
            disabled={readOnly}
            onChange={(e) => change({ pin: e.target.checked })}
          />
        </Field>
      </Section>

      <Section title="Only for staff" about="Visitors never see these.">
        <Field path="source">
          <SuggestionInput
            label="Where it came from"
            value={content.source}
            suggestions={setup.posting.sources}
            emptySuggestions={setup.posting.sources}
            placeholder="Choose one, or type the group’s or channel’s name"
            disabled={readOnly}
            onChange={(source) => change({ source: source.slice(0, setup.limits.source) })}
          />
        </Field>
        <Field path="notes">
          <Textarea
            label="Notes"
            rows={3}
            value={content.notes}
            maxLength={setup.limits.notes}
            showCount
            disabled={readOnly}
            onChange={(e) => change({ notes: e.target.value })}
          />
        </Field>
      </Section>
    </>
  );
}
