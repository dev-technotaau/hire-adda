import Link from 'next/link';
import LostRobot from '@/components/mascot/LostRobot';
import { buttonVariants } from '@/components/ui/Button';

/** A page of the dashboard whose job, application or candidate is gone, or never was, and the way back */
export default function RecordNotFound({ text, backTo }: { text: string; backTo: string }) {
  return (
    <div className="flex min-h-[50dvh] flex-col items-center justify-center px-4 py-10 text-center">
      <LostRobot size="list" className="mb-2" />
      <h2 className="text-xl font-semibold text-[var(--text)]">Not Found</h2>
      <p className="mt-2 text-[var(--text-secondary)]">{text}</p>
      <Link href={backTo} className={buttonVariants({ className: 'mt-5' })}>
        Go Back
      </Link>
    </div>
  );
}
