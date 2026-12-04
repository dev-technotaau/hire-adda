'use client';

import { ArrowDown, ArrowUp, Mail, Phone, Plus, Trash2 } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import { phoneLabel } from '@/lib/community/format';
import { blankContact } from '@/lib/community/post-content';
import type { ContactContent, PostChecks } from '@/types/community-admin';
import { Field, Section, useEditorContext, useIssue } from './context';

/**
 * A post's contacts (docs/community-feed/PLAN.md 5.7, 6.2): up to five, and
 * the permission to show them (D10). Numbers and emails found in the text
 * are offered as contacts.
 *
 * These are plain number fields, not the site's country-code one: staff
 * paste numbers in every form, toll-free ones included, and the API reads
 * them all. That field would put +91 in front of a pasted +91 number.
 */

const isEmpty = (c: ContactContent): boolean => !c.name && !c.phone && !c.whatsapp && !c.email;

/** The number as visitors will see it, when it reads as an Indian one */
function shownAs(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^(?:0091|91(?=\d{10}$)|0+)/, '');
  if (digits.length !== 10 || /^\+(?!91)/.test(raw.trim())) return null;
  const shown = phoneLabel(`+91${digits}`);
  return shown === raw.trim() ? null : `Shown as ${shown}`;
}

function ContactCard({
  contact,
  index,
  count,
  path,
}: {
  contact: ContactContent;
  index: number;
  count: number;
  /** Its place in what's saved, where empty contacts are left out */
  path: string;
}) {
  const { change, readOnly } = useEditorContext();
  const phoneIssue = useIssue(`${path}.phone`);
  const whatsappIssue = useIssue(`${path}.whatsapp`);
  const emailIssue = useIssue(`${path}.email`);
  const set = (patch: Partial<ContactContent>) =>
    change((c) => ({
      ...c,
      contacts: c.contacts.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  const move = (by: -1 | 1) =>
    change((c) => {
      const contacts = [...c.contacts];
      [contacts[index], contacts[index + by]] = [contacts[index + by], contacts[index]];
      return { ...c, contacts };
    });

  return (
    <div className="rounded-xl border border-[var(--border)] p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text)]">
          {count > 1 ? `Contact ${index + 1}` : 'Contact'}
        </h3>
        {!readOnly && (
          <div className="flex gap-1">
            {count > 1 && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Move contact ${index + 1} up`}
                  tooltip="Move up"
                  disabled={index === 0}
                  onClick={() => move(-1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Move contact ${index + 1} down`}
                  tooltip="Move down"
                  disabled={index === count - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove contact ${index + 1}`}
              tooltip="Remove"
              className="text-error"
              onClick={() =>
                change((c) => ({ ...c, contacts: c.contacts.filter((_, i) => i !== index) }))
              }
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Name"
          value={contact.name}
          maxLength={80}
          disabled={readOnly}
          onChange={(e) => set({ name: e.target.value })}
        />
        <Input
          label="Job title"
          placeholder="HR Executive"
          value={contact.title}
          maxLength={80}
          disabled={readOnly}
          onChange={(e) => set({ title: e.target.value })}
        />
        <Field path={`${path}.phone`} quiet>
          <Input
            label="Phone"
            type="tel"
            inputMode="tel"
            placeholder="98765 43210"
            value={contact.phone}
            maxLength={25}
            error={phoneIssue}
            helperText={shownAs(contact.phone) ?? undefined}
            disabled={readOnly}
            onChange={(e) => set({ phone: e.target.value })}
          />
        </Field>
        <Field path={`${path}.whatsapp`} quiet>
          <Input
            label="WhatsApp"
            type="tel"
            inputMode="tel"
            placeholder="98765 43210"
            value={contact.whatsapp}
            maxLength={25}
            error={whatsappIssue}
            helperText={shownAs(contact.whatsapp) ?? undefined}
            disabled={readOnly}
            onChange={(e) => set({ whatsapp: e.target.value })}
          />
          {!readOnly && contact.phone && contact.phone !== contact.whatsapp && (
            <button
              type="button"
              onClick={() => set({ whatsapp: contact.phone })}
              className="text-primary mt-1 text-sm font-medium hover:underline"
            >
              Same as the phone number
            </button>
          )}
        </Field>
        <Field path={`${path}.email`} quiet>
          <Input
            label="Email"
            type="email"
            value={contact.email}
            maxLength={160}
            error={emailIssue}
            disabled={readOnly}
            onChange={(e) => set({ email: e.target.value.trim() })}
          />
        </Field>
        <Input
          label="Best time to call"
          placeholder="Mon to Sat, 10 AM to 6 PM"
          value={contact.bestTime}
          maxLength={80}
          disabled={readOnly}
          onChange={(e) => set({ bestTime: e.target.value })}
        />
      </div>
    </div>
  );
}

const OFFER = {
  phone: { name: 'number', icon: <Phone className="h-4 w-4" aria-hidden="true" /> },
  whatsapp: {
    name: 'WhatsApp number',
    icon: <BrandIcon name="whatsapp" className="h-4 w-4" />,
  },
  email: { name: 'email', icon: <Mail className="h-4 w-4" aria-hidden="true" /> },
} as const;

type Offer = PostChecks['offered'][number];

export default function ContactsField({
  offered,
}: {
  /** Found in the text, and in no contact yet */
  offered: Offer[];
}) {
  const { content, change, setup, readOnly } = useEditorContext();
  const { contacts } = content;
  const max = setup.limits.contacts;

  // The checks count only the contacts that get saved
  const saved = contacts.filter((c) => !isEmpty(c));
  const pathOf = (c: ContactContent, index: number) =>
    isEmpty(c) ? `contacts.empty-${index}` : `contacts.${saved.indexOf(c)}`;

  /** Put it in the last contact, if that part of it is empty, or in a new one */
  const add = ({ field, value }: Offer) =>
    change((c) => {
      const last = c.contacts[c.contacts.length - 1];
      if (last && !last[field]) {
        return { ...c, contacts: [...c.contacts.slice(0, -1), { ...last, [field]: value }] };
      }
      if (c.contacts.length >= max) return c;
      return { ...c, contacts: [...c.contacts, { ...blankContact(), [field]: value }] };
    });
  const full = contacts.length >= max;
  const offers = readOnly
    ? []
    : offered.filter((o) => !full || !contacts[contacts.length - 1]?.[o.field]);

  return (
    <Section
      title="Contacts"
      about={
        setup.oneTapContact
          ? `Up to ${max}. People see them after one tap, with no login.`
          : `Up to ${max}. They always show on the post.`
      }
    >
      <Field path="contacts" className="space-y-3">
        {offers.length > 0 && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-3" role="status">
            <p className="text-sm font-medium text-blue-950">
              Found in the post. Add {offers.length === 1 ? 'it' : 'them'} here, so people can get
              in touch in one tap:
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {offers.map((offer) => (
                <Button
                  key={`${offer.field}-${offer.value}`}
                  size="sm"
                  variant="outline"
                  className="h-auto min-h-8 max-w-full bg-white py-1 whitespace-normal"
                  leftIcon={OFFER[offer.field].icon}
                  onClick={() => add(offer)}
                >
                  <span className="[overflow-wrap:anywhere]">
                    Add the {OFFER[offer.field].name}{' '}
                    {offer.field === 'email' ? offer.value : phoneLabel(offer.value)}
                  </span>
                </Button>
              ))}
            </div>
          </div>
        )}
        {contacts.map((contact, i) => (
          <ContactCard
            key={i}
            contact={contact}
            index={i}
            count={contacts.length}
            path={pathOf(contact, i)}
          />
        ))}
        {!readOnly && !full && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => change((c) => ({ ...c, contacts: [...c.contacts, blankContact()] }))}
          >
            {contacts.length === 0 ? 'Add a contact' : 'Add another contact'}
          </Button>
        )}
      </Field>

      {setup.contactConsent && (
        <Field path="contactConsent">
          <Checkbox
            label="The recruiter has made these contact details public, or agreed to us showing them"
            description="Needed for any post with a number, email or chat link, including in its text. We keep a record of who ticked it, and when."
            checked={content.contactConsent}
            disabled={readOnly}
            onChange={(e) => change({ contactConsent: e.target.checked })}
          />
        </Field>
      )}
    </Section>
  );
}
