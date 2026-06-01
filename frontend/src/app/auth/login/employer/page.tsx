import AuthLayout from '@/components/layout/AuthLayout';
import RoleLoginForm from '@/components/auth/RoleLoginForm';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';

const loginJsonLd = graph(
  webPageSchema({
    url: '/auth/login/employer',
    name: 'Employer Sign In — Hire Adda',
    description:
      'Sign in as an employer to post jobs, search CVs and manage your hiring on Hire Adda.',
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Sign In', url: '/auth/login' },
    { name: 'Employer', url: '/auth/login/employer' },
  ]),
);

export const metadata = {
  title: 'Employer Sign In — Hire Adda',
  description:
    'Sign in as an employer to post jobs, search CVs and manage your hiring on Hire Adda.',
};

export default function EmployerLoginPage() {
  return (
    <AuthLayout>
      <JsonLd id="jsonld-login-employer" data={loginJsonLd} />
      {/* Helpline banner intentionally NOT shown here — RoleLoginForm
          already renders AuthSupportFooter below the form, which itself
          shows the employer helpline when audience='employer'. Rendering
          EmployerHelplineBanner here too duplicated the bar (one above
          + one below the form). */}
      <RoleLoginForm role="employer" />
    </AuthLayout>
  );
}
