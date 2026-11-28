'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import ResumeBuilder from '@/components/candidate/resume-builder/ResumeBuilder';

/**
 * The resume builder (25 Nov 2026): the candidate's profile as a resume in
 * any of the 15 templates, designed in a panel beside a live preview. It
 * fills the screen below the header, and the panel and preview scroll on
 * their own.
 */
export default function ResumeBuilderPage() {
  return (
    <DashboardLayout requiredRole={['CANDIDATE']} fitScreen>
      <ResumeBuilder />
    </DashboardLayout>
  );
}
