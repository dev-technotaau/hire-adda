'use client';

import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import { INDIAN_STATES } from '@/constants/suggestions';
import { isIndiaCountry } from '@/utils/address';

export interface AddressRegion {
  country: string;
  city: string;
  state: string;
  pincode: string;
}

interface AddressRegionFieldsProps extends AddressRegion {
  onChange: (patch: Partial<AddressRegion>) => void;
  /** Error under the pincode / postal code */
  pincodeError?: string;
}

/**
 * Country, then city, state and pincode — in that order, because the country
 * decides the rest: an Indian address picks one of India's states and takes
 * a 6-digit pincode; any other country types its own state or province and
 * postal code. A state saved before stays listed.
 */
export default function AddressRegionFields({
  country,
  city,
  state,
  pincode,
  onChange,
  pincodeError,
}: AddressRegionFieldsProps) {
  const india = isIndiaCountry(country);
  const states: readonly string[] = INDIAN_STATES;
  const stateOptions: { value: string; label: string }[] = states.map((s) => ({
    value: s,
    label: s,
  }));
  if (india && state && !states.includes(state)) {
    stateOptions.unshift({ value: state, label: state });
  }

  return (
    <div className="space-y-4">
      <ServerSuggestionInput
        category="country"
        label="Country"
        placeholder="e.g. India"
        value={country}
        onChange={(v) => onChange({ country: v })}
        onSelect={(v) => onChange({ country: v })}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <ServerSuggestionInput
          category="location"
          label="City"
          placeholder={india ? 'e.g. Bengaluru' : 'e.g. Dubai'}
          value={city}
          onChange={(v) => onChange({ city: v })}
          onSelect={(v) => onChange({ city: v })}
        />
        {india ? (
          <Select
            label="State"
            options={stateOptions}
            value={state}
            onChange={(v) => onChange({ state: v })}
            placeholder="Select state"
            searchable
          />
        ) : (
          <Input
            label="State / Province"
            placeholder="e.g. California"
            value={state}
            onChange={(e) => onChange({ state: e.target.value })}
          />
        )}
        <Input
          label={india ? 'Pincode' : 'Postal Code'}
          placeholder={india ? 'e.g. 560001' : 'e.g. 94105'}
          value={pincode}
          onChange={(e) => onChange({ pincode: e.target.value })}
          maxLength={india ? 6 : 12}
          inputMode={india ? 'numeric' : 'text'}
          error={pincodeError}
        />
      </div>
    </div>
  );
}
