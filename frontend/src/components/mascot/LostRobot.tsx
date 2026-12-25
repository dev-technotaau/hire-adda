'use client';

import dynamic from 'next/dynamic';
import { cn } from '@/lib/utils';

/**
 * The robot lost in the fog (LostRobotScene.tsx), for a page or a search that
 * finds nothing. It is fetched only once it is shown: Next sends the not-found
 * page along with every page of the site, and a search is seldom empty, so all
 * visitors would load it for nothing otherwise. Its room is kept, so nothing
 * moves when it arrives.
 */
const Scene = dynamic(() => import('./LostRobotScene'), { ssr: false });

const ROOM = {
  page: 'h-52 w-80 max-w-full sm:h-60 sm:w-96',
  /** Smaller, inside a page that has more to show */
  list: 'h-36 w-64 max-w-full',
};

export default function LostRobot({
  size = 'page',
  className,
}: {
  size?: keyof typeof ROOM;
  className?: string;
}) {
  return (
    <div className={cn('mx-auto', ROOM[size], className)}>
      <Scene />
    </div>
  );
}
