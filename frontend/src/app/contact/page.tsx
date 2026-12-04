'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Briefcase, Mail, MapPin, Clock, Phone } from 'lucide-react';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import ContactMethodCard, { type ContactMethod } from '@/components/contact/ContactMethodCard';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import SupportRequestForm from '@/components/support/SupportRequestForm';
import { breadcrumbSchema, contactPageSchema, graph } from '@/lib/json-ld';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/auth.store';

/*
 * Every card that CAN act now has an `href`, so the whole card is a real target
 * — previously only Call Us did, while all four styled their detail line in the
 * link colour. `copyValue` adds a copy control beside the value; `live` opts the
 * Office Hours card into its open/closed badge. See ContactMethodCard.
 */
const contactInfo: ContactMethod[] = [
  {
    icon: Mail,
    title: 'Email Us',
    detail: 'support@hireadda.in',
    description: 'We typically respond within 24 hours',
    href: 'mailto:support@hireadda.in',
    copyValue: 'support@hireadda.in',
    actionLabel: 'Email support@hireadda.in',
  },
  {
    // WhatsApp moved out of this list to the sitewide floating button
    // (`components/common/WhatsAppFloatingButton.tsx`), which keeps the same
    // wa.me destination. This card is the phone line.
    icon: Phone,
    title: 'Call Us',
    detail: '+91 1762 469136',
    description: 'Mon - Fri, 9:00 AM - 6:00 PM IST',
    href: 'tel:+911762469136',
    copyValue: '+911762469136',
    actionLabel: 'Call +91 1762 469136',
  },
  {
    icon: MapPin,
    title: 'Visit Us',
    detail: 'Chandigarh, India',
    description: '16 FF, Blue Ridge-2, Peer Muchalla, Chandigarh, Punjab 140603',
    // A plain maps SEARCH url — no API key, no embed, and it resolves the same
    // way whether the visitor lands on Google Maps in a browser or gets handed
    // off to the native app.
    href: 'https://www.google.com/maps/search/?api=1&query=16+FF%2C+Blue+Ridge-2%2C+Peer+Muchalla%2C+Chandigarh%2C+Punjab+140603',
    copyValue: '16 FF, Blue Ridge-2, Peer Muchalla, Chandigarh, Punjab 140603',
    actionLabel: 'Get directions to Blue Ridge-2, Peer Muchalla, Chandigarh',
  },
  {
    icon: Clock,
    title: 'Office Hours',
    detail: 'Mon - Fri, 9:00 AM - 6:00 PM IST',
    description: 'Closed on weekends and public holidays',
    // The only card with nothing to activate, so it earns its place by being
    // the only LIVE one. The badge is computed in Asia/Kolkata, and the
    // description above it carries the public-holiday caveat the clock cannot.
    live: true,
  },
];

export default function ContactPage() {
  // The hiring team card is for employers and visitors, not signed-in candidates
  const role = useAuthStore((s) => s.user?.role);
  const contactJsonLd = graph(
    contactPageSchema({
      url: '/contact',
      name: 'Contact Hire Adda',
      description:
        'Get in touch with Hire Adda. Support, sales, billing, privacy, and security contact channels — all in one place.',
      speakableCssSelectors: ['h1', '.subtitle'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Contact', url: '/contact' },
    ]),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-contact" data={contactJsonLd} />
      {/* Hero Section */}
      <section className="bg-primary-50 under-public-header relative overflow-hidden">
        {/* Background photo — a friendly support specialist (back from 22 Nov
            2026, after the wooden-blocks shot), with bright negative space on the
            left for the headline to sit over. Keep that empty left third when
            swapping the image: the scrims below assume the subject sits on the
            right. Anchored to the TOP, not the centre: the photo is taller than
            the hero on wide screens, and a centre crop cut her head off under
            the header, so it crops from the bottom and sides only. */}
        <Image
          src="/images/contact-hero.jpg"
          alt="A Hire Adda support specialist wearing a headset, smiling and ready to help"
          fill
          priority
          sizes="100vw"
          className="object-cover object-top"
        />
        {/* Legibility scrims: (1) a left→right white wash so the headline on the
            left stays crisp while the photo's subject on the right shows
            through; (2) a flatter white wash on mobile only, where the photo
            crops tighter behind the full-width text. */}
        <div className="absolute inset-0 bg-gradient-to-r from-white via-white/85 to-transparent" />
        <div className="absolute inset-0 bg-white/55 sm:bg-transparent" />
        {/* Top scrim for the overlaying header. At scroll-top the public
            header is transparent and sits over this photograph; the left→right
            wash above only protects the left side, so the nav links and auth
            buttons on the right would land on raw image. This 80px veil keeps
            the whole bar legible and stops exactly where the header ends, so
            the composition below it is untouched. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white via-white/75 to-transparent"
        />

        <div className="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28 lg:px-8">
          <div className="max-w-xl">
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Get in <span className="text-primary">Touch</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg text-[var(--text-secondary)]">
              Have a question, feedback, or need help? We&apos;d love to hear from you. Our team is
              here to assist you with anything you need.
            </p>
          </div>
        </div>
      </section>

      {/* Contact Form & Info */}
      <section className="bg-white py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-5">
            {/* Form */}
            <div className="lg:col-span-3">
              <div className="rounded-xl border border-[var(--border)] bg-white p-6 sm:p-8">
                <h2 className="text-2xl font-bold text-[var(--text)]">Send Us a Message</h2>
                <p className="mt-2 text-[var(--text-secondary)]">
                  Fill out the form below and we will get back to you as soon as possible.
                </p>

                {/* The shared help desk form: signed-in people get the ticket on
                    their account, guests a link that opens it; employers can
                    switch to the hiring team's form from the topic list. */}
                <SupportRequestForm
                  surface="contact-page"
                  pageContext="contact"
                  audience="all"
                  allowHiringEnquiry
                  className="mt-8"
                />
              </div>
            </div>

            {/* Contact Info */}
            <div className="lg:col-span-2">
              <div className="space-y-6">
                {contactInfo.map((info) => (
                  <ContactMethodCard key={info.title} {...info} />
                ))}
                {/* Employers hiring: straight to the hiring team */}
                {role !== 'CANDIDATE' && (
                  <Link
                    href={ROUTES.PUBLIC.HIRING_ENQUIRY}
                    className="hover:border-primary/40 flex items-start gap-4 rounded-xl border border-[var(--border)] bg-white p-5 transition-colors"
                  >
                    <div className="bg-primary-light flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
                      <Briefcase className="text-primary h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-semibold text-[var(--text)]">Hiring for your company?</p>
                      <p className="text-primary mt-0.5 text-sm font-medium">
                        Talk to our hiring team
                      </p>
                      <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        Tell us the roles; a hiring specialist calls you back.
                      </p>
                    </div>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Breadcrumbs — bottom-of-content placement (above site footer)
          for visual consistency with company-detail / job-detail.
          BreadcrumbList JSON-LD is already in the page's combined
          `breadcrumbSchema()` graph above, so `withSchema={false}`. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Contact' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
