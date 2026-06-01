import AuthLayout from '@/components/layout/AuthLayout';
import RoleRegisterForm from '@/components/auth/RoleRegisterForm';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';

const registerJsonLd = graph(
  webPageSchema({
    url: '/auth/register/employer',
    name: 'Employer Registration — Hire Adda',
    description: 'Create your employer account on Hire Adda to post jobs and find candidates.',
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Register', url: '/auth/register' },
    { name: 'Employer', url: '/auth/register/employer' },
  ]),
);

export const metadata = {
  title: 'Employer Registration — Hire Adda',
  description: 'Create your employer account on Hire Adda to post jobs and find candidates.',
};

export default function EmployerRegisterPage() {
  return (
    <AuthLayout>
      <JsonLd id="jsonld-register-employer" data={registerJsonLd} />
      {/* Helpline banner intentionally NOT shown here — RoleRegisterForm
          already renders AuthSupportFooter below the form, which itself
          shows the employer helpline when audience='employer'. Rendering
          EmployerHelplineBanner here too duplicated the bar (one above
          + one below the form). */}
      <RoleRegisterForm role="EMPLOYER" />
    </AuthLayout>
  );
}
