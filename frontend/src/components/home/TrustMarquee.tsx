'use client';

import { motion, useReducedMotion } from 'framer-motion';
import {
  BadgeCheck,
  Sparkles,
  Zap,
  FileText,
  Bell,
  MessageSquare,
  Lock,
  Headphones,
  Search,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

/**
 * TrustMarquee — an infinite, auto-scrolling strip of value/trust-signal pills
 * (not company logos — by request). A lightweight "why professionals choose us"
 * band that adds motion between heavier sections. The track is duplicated and
 * translated -50% for a seamless loop; disabled for reduced-motion users.
 */
const ITEMS: { icon: LucideIcon; label: string }[] = [
  { icon: BadgeCheck, label: 'Verified employers' },
  { icon: Sparkles, label: 'AI-powered matching' },
  { icon: Zap, label: '1-click quick apply' },
  { icon: FileText, label: 'Free resume builder' },
  { icon: Bell, label: 'Smart job alerts' },
  { icon: MessageSquare, label: 'Real-time chat' },
  { icon: Lock, label: 'Data encrypted' },
  { icon: Headphones, label: 'Assisted hiring' },
  { icon: Search, label: 'CV database access' },
  { icon: ShieldCheck, label: 'Secure & trusted' },
];

export default function TrustMarquee() {
  const reduce = useReducedMotion();
  const row = [...ITEMS, ...ITEMS];

  return (
    <section className="bg-white py-12">
      <div className="mb-7 text-center">
        <p className="text-sm font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          Why professionals choose Hire Adda
        </p>
      </div>
      <div
        className="relative overflow-hidden"
        style={{
          maskImage: 'linear-gradient(90deg, transparent, black 8%, black 92%, transparent)',
          WebkitMaskImage: 'linear-gradient(90deg, transparent, black 8%, black 92%, transparent)',
        }}
      >
        <motion.div
          className="flex w-max gap-4"
          animate={reduce ? undefined : { x: ['0%', '-50%'] }}
          transition={reduce ? undefined : { duration: 32, ease: 'linear', repeat: Infinity }}
        >
          {row.map((item, i) => {
            const Icon = item.icon;
            return (
              <div
                key={i}
                className="flex flex-none items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-5 py-2.5"
              >
                <Icon className="text-primary h-4 w-4" aria-hidden="true" />
                <span className="text-sm font-medium whitespace-nowrap text-[var(--text)]">
                  {item.label}
                </span>
              </div>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
