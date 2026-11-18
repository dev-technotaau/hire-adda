import { useState } from 'react';
import { MapPin, Plus } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Tag from '@/components/ui/Tag';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import AddressRegionFields from '@/components/ui/AddressRegionFields';
import { postalCodeProblem } from '@/utils/address';
import type { EmployerProfileSectionProps } from './types';

export default function AddressSection({
  form,
  updateField,
  addToArray,
  removeFromArray,
}: EmployerProfileSectionProps) {
  const [locationInput, setLocationInput] = useState('');

  return (
    <div className="space-y-4">
      <ServerSuggestionInput
        category="location"
        label="Headquarters"
        placeholder="e.g. Bangalore, Karnataka"
        value={form.headquarters || ''}
        onChange={(v) => updateField('headquarters', v)}
        onSelect={(v) => updateField('headquarters', v)}
        leftIcon={<MapPin className="h-4 w-4" />}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Address Line 1"
          placeholder="Street address, building name"
          value={form.addressLine1 || ''}
          onChange={(e) => updateField('addressLine1', e.target.value)}
        />
        <Input
          label="Address Line 2"
          placeholder="Floor, suite, area (optional)"
          value={form.addressLine2 || ''}
          onChange={(e) => updateField('addressLine2', e.target.value)}
        />
      </div>
      {/* Country first: it decides the state list and the pincode's format */}
      <AddressRegionFields
        country={form.country || 'India'}
        city={form.city || ''}
        state={form.state || ''}
        pincode={form.pincode || ''}
        onChange={(patch) => {
          if (patch.country !== undefined) updateField('country', patch.country);
          if (patch.city !== undefined) updateField('city', patch.city);
          if (patch.state !== undefined) updateField('state', patch.state);
          if (patch.pincode !== undefined) updateField('pincode', patch.pincode);
        }}
        pincodeError={postalCodeProblem(form.pincode || '', form.country) ?? undefined}
      />

      {/* Office Locations */}
      <div>
        <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
          Additional Office Locations
        </label>
        <p className="mb-3 text-xs text-[var(--text-muted)]">
          Add other cities or locations where you have offices
        </p>
        <div className="flex gap-2">
          <div className="flex-1">
            <ServerSuggestionInput
              category="location"
              placeholder="e.g. Mumbai, Maharashtra"
              value={locationInput}
              onChange={setLocationInput}
              onSelect={(v) => addToArray('locations', v, setLocationInput)}
              onList={(items) => addToArray('locations', items, setLocationInput)}
            />
          </div>
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => addToArray('locations', locationInput, setLocationInput)}
            disabled={!locationInput.trim()}
            tooltip="Add location"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        {(form.locations || []).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {(form.locations || []).map((l) => (
              <Tag key={l} label={l} onRemove={() => removeFromArray('locations', l)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
