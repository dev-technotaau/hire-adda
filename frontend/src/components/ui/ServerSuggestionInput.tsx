'use client';

import { useState } from 'react';
import SuggestionInput from '@/components/onboarding/SuggestionInput';
import { useFormPlaces } from '@/hooks/use-search';
import { useSuggest } from '@/hooks/use-suggestions';
import { listEntryFor, type ListSeparators } from '@/lib/list-entry';

interface ServerSuggestionInputProps {
  /** ES suggestion category key (e.g. 'skill', 'location', 'industry') */
  category: string;
  /** Optional region filter (e.g. 'IN', 'US') */
  region?: string;
  /** Min chars before querying server (default 0) */
  minChars?: number;
  /** Max results to fetch (default 15) */
  limit?: number;
  /**
   * Suggestions that fit what was chosen before this field (an education
   * entry's degrees for its level, a degree's branches…): listed first, and
   * shown as soon as the empty field is focused. The category's own
   * suggestions follow, so anything can still be typed.
   */
  contextual?: readonly string[];
  // All SuggestionInput props except `suggestions`
  /** When something has to find the field (useFieldId) */
  id?: string;
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onSelect?: (value: string) => void;
  error?: string;
  helperText?: string;
  required?: boolean;
  leftIcon?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  /**
   * The field adds to a list (SuggestionInput): a comma or line break adds
   * what's before it, a pasted list every item, Enter what's typed. How it
   * splits and the longest new item follow the category (listEntryFor)
   * unless given.
   */
  onList?: (items: string[]) => void;
  listSeparators?: ListSeparators;
  maxItemLength?: number;
  itemNoun?: string;
}

export default function ServerSuggestionInput({
  category,
  region,
  minChars = 0,
  limit = 15,
  contextual,
  value,
  onChange,
  listSeparators,
  maxItemLength,
  itemNoun,
  ...rest
}: ServerSuggestionInputProps) {
  const fit = listEntryFor(category);
  const [query, setQuery] = useState(value || '');
  // Typed in, not only filled from a saved profile: only then are places fetched
  const [typed, setTyped] = useState(false);

  const { suggestions } = useSuggest({
    category,
    query,
    limit,
    region,
    minChars,
  });
  // A location field also offers every place the place search knows (towns,
  // tehsils, villages, post offices), under the Places list staff approve
  const { places } = useFormPlaces(category === 'location' && typed ? query : '');

  // The fitting ones first, then the rest without repeats
  const merged =
    contextual && contextual.length > 0
      ? (() => {
          const seen = new Set(contextual.map((s) => s.toLowerCase()));
          return [...contextual, ...suggestions.filter((s) => !seen.has(s.toLowerCase()))];
        })()
      : suggestions;

  const handleChange = (v: string) => {
    setQuery(v);
    setTyped(true);
    onChange(v);
  };

  return (
    <SuggestionInput
      {...rest}
      value={value}
      onChange={handleChange}
      suggestions={merged}
      sections={places.length > 0 ? [{ label: 'More places', items: places }] : undefined}
      emptySuggestions={contextual}
      listSeparators={listSeparators ?? fit.separators}
      maxItemLength={maxItemLength ?? fit.maxItemLength}
      itemNoun={itemNoun ?? fit.itemNoun}
    />
  );
}
