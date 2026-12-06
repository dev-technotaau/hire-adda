'use client';

import { useState, useCallback, forwardRef } from 'react';
import AutoSuggest, {
  type SuggestOption,
  type AutoSuggestRef,
  type AdditionalSuggestSection,
} from '@/components/ui/AutoSuggest';
import { useFormPlaces } from '@/hooks/use-search';
import { useSuggest } from '@/hooks/use-suggestions';
import { listEntryFor, type ListSeparators } from '@/lib/list-entry';

interface ServerAutoSuggestProps {
  /** ES suggestion category key (e.g. 'skill', 'location', 'industry') */
  category: string;
  /** Optional region filter (e.g. 'IN', 'US') */
  region?: string;
  /** Max results to fetch (default 30) */
  limit?: number;
  /**
   * Suggestions that fit what was chosen before this field (a job's skills
   * for its title, the branches of the degrees it accepts…): listed under
   * `contextualLabel` as soon as the empty field is focused, and first while
   * typing. The category's own suggestions follow, so anything can be added.
   */
  contextual?: readonly string[];
  /** The heading over the contextual suggestions (default "Suggested") */
  contextualLabel?: string;
  /** The contextual suggestions are still being fetched */
  contextualLoading?: boolean;
  // All AutoSuggest props except `suggestions`, `isLoading`, `onInputChange`
  /** When something has to find the field (useFieldId) */
  id?: string;
  label?: string;
  placeholder?: string;
  error?: string;
  helperText?: string;
  required?: boolean;
  disabled?: boolean;
  multiple?: boolean;
  value?: string | string[];
  onChange?: (value: string | string[]) => void;
  allowCreate?: boolean;
  createLabel?: (query: string) => string;
  maxSelections?: number;
  minChars?: number;
  inputSize?: 'sm' | 'md' | 'lg';
  className?: string;
  debounceMs?: number;
  /**
   * How a typed or pasted list splits (AutoSuggest), and the longest new
   * value: by default from the category (lib/list-entry.ts listEntryFor).
   * An employer's eleven skills became one 279-character skill, 18 Nov 2026.
   */
  separators?: ListSeparators | 'none';
  maxItemLength?: number;
  itemNoun?: string;
}

const ServerAutoSuggest = forwardRef<AutoSuggestRef, ServerAutoSuggestProps>(
  (
    {
      category,
      region,
      limit = 30,
      contextual,
      contextualLabel = 'Suggested',
      contextualLoading = false,
      separators,
      maxItemLength,
      itemNoun,
      ...rest
    },
    ref,
  ) => {
    const fit = listEntryFor(category);
    const [query, setQuery] = useState('');

    const { suggestions, isLoading } = useSuggest({
      category,
      query,
      limit,
      region,
    });
    // A location field also offers every place the place search knows (towns,
    // tehsils, villages, post offices), under the Places list staff approve
    const { places, isLoading: placesLoading } = useFormPlaces(
      category === 'location' ? query : '',
    );

    // The fitting ones first, then the rest without repeats
    const fitting = contextual ?? [];
    const seen = new Set(fitting.map((s) => s.toLowerCase()));
    const options: SuggestOption[] = [
      ...fitting,
      ...suggestions.filter((s) => !seen.has(s.toLowerCase())),
    ].map((s) => ({ label: s, value: s }));

    const focusSections: AdditionalSuggestSection[] =
      fitting.length > 0 || contextualLoading
        ? [
            {
              label: contextualLabel,
              options: fitting.map((s) => ({ label: s, value: s })),
              isLoading: contextualLoading,
            },
          ]
        : [];

    const moreSections: AdditionalSuggestSection[] =
      places.length > 0 || placesLoading
        ? [
            {
              label: 'More places',
              options: places.map((text) => ({ label: text, value: text })),
              isLoading: placesLoading,
            },
          ]
        : [];

    const handleInputChange = useCallback((q: string) => {
      setQuery(q);
    }, []);

    return (
      <AutoSuggest
        ref={ref}
        {...rest}
        // A multiple field that takes new values splits a list (AutoSuggest's
        // own default), on lines only where the category's values hold commas
        separators={separators ?? (fit.separators === 'lines' ? 'lines' : undefined)}
        maxItemLength={maxItemLength ?? fit.maxItemLength}
        itemNoun={itemNoun ?? fit.itemNoun}
        suggestions={options}
        isLoading={isLoading}
        onInputChange={handleInputChange}
        focusSections={focusSections}
        additionalSections={moreSections}
      />
    );
  },
);

ServerAutoSuggest.displayName = 'ServerAutoSuggest';

export default ServerAutoSuggest;
