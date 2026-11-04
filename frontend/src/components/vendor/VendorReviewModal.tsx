'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { vendorService } from '@/services/vendor.service';
import type { ApiError } from '@/types/api';

/**
 * Rate a recruitment partner: from its public page, and on the requests page
 * right after the employer says it hired through them. One review per
 * employer and vendor; sending again updates it.
 */
export default function VendorReviewModal({
  slug,
  businessName,
  intro,
  onClose,
  onSaved,
}: {
  slug: string;
  businessName: string;
  /** A line above the stars (e.g. why we ask now) */
  intro?: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');

  const submit = useMutation({
    mutationFn: () => vendorService.upsertReview({ slug, rating, text: text.trim() || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendors', 'reviews', slug] });
      queryClient.invalidateQueries({ queryKey: ['vendors', 'public', slug] });
      queryClient.invalidateQueries({ queryKey: ['vendor', 'sent-leads'] });
      showToast.success('Thanks — your review has been posted');
      onSaved?.();
      onClose();
    },
    onError: (err) => {
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed to submit review');
    },
  });

  return (
    <Modal isOpen onClose={onClose} title={`Review ${businessName}`} size="md">
      <div className="space-y-4">
        {intro && <p className="text-sm text-[var(--text-secondary)]">{intro}</p>}
        <div>
          <label className="mb-2 block text-sm font-medium text-[var(--text)]">Your rating</label>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                className={n <= rating ? 'text-amber-500' : 'text-gray-300 hover:text-amber-300'}
                aria-label={`${n} stars`}
                aria-pressed={n === rating}
              >
                <Star className="h-7 w-7 fill-current" />
              </button>
            ))}
          </div>
        </div>
        <Textarea
          label="What did you think? (optional)"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Share details about your experience working with this recruitment partner."
        />
        <p className="text-xs text-[var(--text-muted)]">
          Reviewers who&apos;ve worked with this partner through Hire Adda show a
          &quot;Verified&quot; badge automatically, and &quot;Hired through Hire Adda&quot; once
          they recorded a hire.
        </p>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => submit.mutate()} isLoading={submit.isPending}>
            <Star className="mr-1.5 h-4 w-4" /> Submit review
          </Button>
        </div>
      </div>
    </Modal>
  );
}
