'use client';

import { createContext, use, useId, type ReactNode } from 'react';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Switch from '@/components/ui/Switch';
import Textarea from '@/components/ui/Textarea';
import {
  NUMBER_LIMITS,
  TEXT_LIMITS,
  valueAt,
  type NumberPath,
  type SettingsForm,
  type TextPath,
} from '@/lib/community/settings-form';
import NumberInput from '../editor/NumberInput';

/** The Settings page's fields: each knows its setting by its path (PLAN.md 6.9). */

export interface SettingsContextValue {
  form: SettingsForm;
  /** Change a section's settings */
  set: <K extends keyof SettingsForm>(section: K, change: Partial<SettingsForm[K]>) => void;
  problems: Record<string, string>;
  /** This person can only look */
  readOnly: boolean;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);
export const SettingsProvider = SettingsContext.Provider;

export function useSettingsForm(): SettingsContextValue {
  const value = use(SettingsContext);
  if (!value) throw new Error('Settings fields need a SettingsProvider');
  return value;
}

/** A setting by its path, and how to change it */
function useSetting(path: string) {
  const { form, set, problems, readOnly } = useSettingsForm();
  const [section, name] = path.split('.') as [keyof SettingsForm, string];
  return {
    value: valueAt(form, path),
    change: (value: unknown) => set(section, { [name]: value } as never),
    error: problems[path],
    disabled: readOnly,
  };
}

/** A titled part of the page. Its id is where the list at the top goes. */
export function Section({
  id,
  title,
  about,
  children,
}: {
  id: string;
  title: string;
  about?: ReactNode;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section id={id} aria-labelledby={heading} className="scroll-mt-24">
      <Card>
        <div className="space-y-5">
          <div>
            <h2
              id={heading}
              tabIndex={-1}
              className="text-lg font-semibold text-[var(--text)] outline-none"
            >
              {title}
            </h2>
            {about && (
              <div className="mt-0.5 max-w-3xl text-sm text-[var(--text-secondary)]">{about}</div>
            )}
          </div>
          {children}
        </div>
      </Card>
    </section>
  );
}

/** Two fields beside each other where there's room */
export const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{children}</div>
);

export function TextSetting({
  path,
  label,
  help,
  rows,
}: {
  path: TextPath;
  label: string;
  help?: string;
  /** More than one line */
  rows?: number;
}) {
  const { value, change, error, disabled } = useSetting(path);
  const props = {
    label,
    error,
    disabled,
    helperText: help,
    value: String(value),
    maxLength: TEXT_LIMITS[path][1],
  };
  return rows ? (
    <Textarea {...props} rows={rows} showCount onChange={(e) => change(e.target.value)} />
  ) : (
    <Input {...props} onChange={(e) => change(e.target.value)} />
  );
}

export function NumberSetting({
  path,
  label,
  help,
}: {
  path: NumberPath;
  label: string;
  help?: string;
}) {
  const { value, change, error, disabled } = useSetting(path);
  return (
    <NumberInput
      label={label}
      error={error}
      disabled={disabled}
      helperText={help}
      maxLength={String(NUMBER_LIMITS[path][1]).length}
      value={value as number | null}
      onValueChange={change}
    />
  );
}

export function SwitchSetting({
  path,
  label,
  about,
}: {
  path: string;
  label: string;
  about?: string;
}) {
  const { value, change, disabled } = useSetting(path);
  return (
    <Switch
      label={label}
      description={about}
      checked={Boolean(value)}
      disabled={disabled}
      onChange={(e) => change(e.target.checked)}
    />
  );
}

/** Several switches as a list */
export function SwitchList({
  items,
}: {
  items: Array<{ path: string; label: string; about?: string }>;
}) {
  return (
    <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
      {items.map((item) => (
        <li key={item.path} className="px-4 py-3">
          <SwitchSetting {...item} />
        </li>
      ))}
    </ul>
  );
}
