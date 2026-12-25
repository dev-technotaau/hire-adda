'use client';

import type { ComponentProps } from 'react';
import IntentLink from '@/components/common/IntentLink';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/auth.store';

/** To a candidate's own page: straight there when signed in, else by way of signing up */
export default function MemberLink({ href, ...props }: ComponentProps<typeof IntentLink>) {
  const candidate = useAuthStore((s) => s.user?.role === 'CANDIDATE');
  return (
    <IntentLink
      {...props}
      rel="nofollow"
      href={
        candidate ? href : `${ROUTES.AUTH.REGISTER_CANDIDATE}?redirect=${encodeURIComponent(href)}`
      }
    />
  );
}
