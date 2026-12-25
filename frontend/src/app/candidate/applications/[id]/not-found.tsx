import RecordNotFound from '@/components/common/RecordNotFound';
import { ROUTES } from '@/constants/routes';

export default function NotFound() {
  return (
    <RecordNotFound
      text="The application you’re looking for doesn’t exist or has been removed."
      backTo={ROUTES.CANDIDATE.APPLICATIONS}
    />
  );
}
