import {
  ArrowRight,
  Baby,
  Building2,
  Calendar,
  FileText,
  HelpCircle,
  Info,
  LayoutDashboard,
  MessageSquare,
  Pill,
  Settings,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { APP_IMAGES } from '../data/assets';
import { AppLink } from '../components/ui/Button';
import { ImageWithFallback } from '../components/ui/Feedback';
import { PageHeader } from '../components/shared/PageHeader';
export { ServicesPage } from './ServicesPage';

export function AboutPage() {
  const { t } = useApp();

  return (
    <div className="bg-canvas text-ink">
      <PageHeader
        variant="crimson"
        kicker={t.nav.about}
        title={t.aboutSection.heading}
        description={t.aboutSection.description}
        icon={<Info className="h-5 w-5" aria-hidden="true" />}
        maxWidth="max-w-6xl"
      />
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-border bg-surface p-6 text-base leading-relaxed text-ink-secondary shadow-[var(--cc-shadow-sm)] sm:p-8 lg:col-span-6">
            {t.aboutSection.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          <div className="lg:col-span-6">
            <ImageWithFallback
              src={APP_IMAGES.doctorConsultation}
              alt={t.aboutSection.imageAlt}
              aspectClass="aspect-[4/3]"
            />
          </div>
        </div>

        <section className="mt-14 border-t border-border pt-12">
          <h2 className="font-display text-2xl font-bold tracking-tight text-ink">
            {t.whySwasthyaSetu.heading}
          </h2>
          <p className="mt-2 text-base text-ink-muted">{t.whySwasthyaSetu.description}</p>
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2">
            {t.whySwasthyaSetu.points.map((point) => (
              <div
                key={point.title}
                className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]"
              >
                <h3 className="text-base font-semibold text-ink">{point.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">{point.description}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="mt-12 flex flex-wrap gap-3">
          <AppLink to="/services" variant="primary" size="md">
            <span>{t.servicesSection.viewAllLink}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </AppLink>
          <AppLink to="/contact" variant="outline" size="md">
            {t.nav.contact}
          </AppLink>
        </div>
      </div>
    </div>
  );
}

export function HowItWorksPage() {
  const { t } = useApp();

  return (
    <div className="bg-canvas text-ink">
      <PageHeader
        variant="crimson"
        kicker={t.nav.howItWorks}
        title={t.howItWorks.heading}
        description={t.howItWorks.description}
        maxWidth="max-w-5xl"
      />
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <ol className="space-y-4">
          {t.howItWorks.steps.map((step) => (
            <li
              key={step.number}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)] sm:grid-cols-12 sm:gap-6"
            >
              <span className="font-display text-2xl font-bold text-brand tabular-nums sm:col-span-2">
                {step.number}
              </span>
              <div className="sm:col-span-10">
                <h2 className="text-xl font-semibold text-ink">{step.title}</h2>
                <p className="mt-2 max-w-prose text-base leading-relaxed text-ink-muted">
                  {step.description}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-10 flex flex-wrap gap-3">
          <AppLink to="/services" variant="primary" size="md">
            <span>{t.servicesSection.viewAllLink}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </AppLink>
          <AppLink to="/faq" variant="outline" size="md">
            {t.nav.faq}
          </AppLink>
        </div>
      </div>
    </div>
  );
}

const APP_NAV_ICONS = {
  'app-dashboard': LayoutDashboard,
  'app-appointments': Calendar,
  'app-hospitals': Building2,
  'app-doctors': Stethoscope,
  'app-medicines': Pill,
  'app-records': FileText,
  'app-messages': MessageSquare,
  'app-ai': Sparkles,
  'app-maternal': Baby,
  'app-help': HelpCircle,
  'app-settings': Settings,
} as const;

export function AppPreviewPage() {
  const { t } = useApp();

  return (
    <div className="bg-canvas text-ink">
      <PageHeader
        variant="neutral"
        kicker={t.nav.appFoundation}
        title={t.appPreviewPage.heading}
        description={t.appPreviewPage.description}
        maxWidth="max-w-5xl"
      />
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="flex items-start gap-3 rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)]">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-ink">{t.appPreviewPage.noticeTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              {t.appPreviewPage.noticeBody}
            </p>
          </div>
        </div>

        <section className="mt-10" aria-labelledby="app-nav-blueprint-heading">
          <h2
            id="app-nav-blueprint-heading"
            className="font-display text-xl font-bold tracking-tight text-ink"
          >
            {t.appPreviewPage.navHeading}
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {t.appPreviewPage.items.map((item) => {
              const Icon = APP_NAV_ICONS[item.id as keyof typeof APP_NAV_ICONS] ?? LayoutDashboard;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)]"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </span>
                    <h3 className="text-base font-semibold text-ink">{item.label}</h3>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">{item.description}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

export function LegalPage({ type }: { type: 'privacy' | 'terms' }) {
  const { t } = useApp();
  const title = type === 'privacy' ? t.legal.privacyTitle : t.legal.termsTitle;
  const updated = type === 'privacy' ? t.legal.privacyUpdated : t.legal.termsUpdated;
  const sections = type === 'privacy' ? t.legal.privacySections : t.legal.termsSections;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      <header className="border-b border-border pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-ink-muted">{updated}</p>
      </header>
      <div className="mt-8 space-y-8">
        {sections.map((section) => (
          <section key={section.heading}>
            <h2 className="text-lg font-semibold text-ink">{section.heading}</h2>
            <p className="mt-2 text-base leading-relaxed text-ink-secondary">{section.body}</p>
          </section>
        ))}
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { t } = useApp();

  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
      <div className="rounded-2xl border border-border bg-surface p-8 shadow-[var(--cc-shadow-sm)] sm:p-10">
        <p className="font-display text-5xl font-bold text-brand tabular-nums">{t.notFound.code}</p>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink">
          {t.notFound.heading}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-ink-muted">{t.notFound.description}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <AppLink to="/" variant="primary" size="md">
            {t.notFound.primaryCta}
          </AppLink>
          <AppLink to="/help" variant="outline" size="md">
            {t.notFound.secondaryCta}
          </AppLink>
        </div>
      </div>
    </div>
  );
}
