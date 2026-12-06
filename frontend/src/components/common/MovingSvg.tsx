'use client';

import type { SVGProps } from 'react';
import { usePauseOffscreen } from '@/hooks/use-pause-offscreen';

/**
 * The <svg> of a drawing that moves (the listings' sign-up cards, the
 * community feed's cards): its motion keeps still while it's off screen
 * (hooks/use-pause-offscreen.ts).
 */
export default function MovingSvg(props: SVGProps<SVGSVGElement>) {
  const ref = usePauseOffscreen<SVGSVGElement>();
  return <svg ref={ref} {...props} />;
}
