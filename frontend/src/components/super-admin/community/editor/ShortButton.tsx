import type { LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';

/** A button that's only its icon on narrow screens */
export default function ShortButton({
  label,
  icon: Icon,
  className,
  ...props
}: {
  label: string;
  icon: LucideIcon;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      aria-label={label}
      className={cn('max-sm:w-11 max-sm:px-0', className)}
      {...props}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="max-sm:hidden">{label}</span>
    </Button>
  );
}
