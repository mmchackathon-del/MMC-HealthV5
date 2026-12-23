import { ArrowRight, LifeBuoy, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AppLink, Button } from '../components/ui/Button';
import { PageHeader } from '../components/shared/PageHeader';

export function HelpPage() {
  const { t, p2, restartOnboarding } = useApp();

  return (
    <div>
      <PageHeader
        variant="crimson"
        maxWidth="max-w-5xl"
        icon={<LifeBuoy className="h-5 w-5" aria-hidden="true" />}
        kicker={t.nav.help}
        title={t.helpPage.heading}
        description={t.helpPage.description}
      />

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <section aria-labelledby="getting-started-heading">
          <h2
            id="getting-started-heading"
            className="font-display text-2xl font-bold tracking-tight text-ink"
          >
            {t.helpPage.gettingStartedHeading}
          </h2>
          <ol className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-3">
            {t.helpPage.gettingStartedSteps.map((step) => (
              <li
                key={step.number}
                className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-brand-soft font-display text-sm font-bold text-brand tabular-nums">
                  {step.number}
                </span>
              <h3 className="mt-2 text-base font-semibold text-ink">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{step.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="instructions-heading" className="mt-12 border-t border-border pt-10">
        <h2
          id="instructions-heading"
          className="font-display text-2xl font-bold tracking-tight text-ink"
        >
          {t.helpPage.instructionsHeading}
        </h2>
        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
          {t.helpPage.instructions.map((item) => (
            <div key={item.title} className="border-t border-border-strong pt-4">
              <h3 className="text-base font-semibold text-ink">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12 grid grid-cols-1 gap-6 border-t border-border pt-10 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <h2 className="text-lg font-semibold text-ink">{t.helpPage.supportHeading}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            {t.helpPage.supportDescription}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <AppLink to="/contact" variant="primary" size="md">
              <span>{t.helpPage.supportCta}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </AppLink>
            <AppLink to="/faq" variant="outline" size="md">
              {t.nav.faq}
            </AppLink>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <h2 className="text-lg font-semibold text-ink">{t.helpPage.accessibilityHeading}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            {t.helpPage.accessibilityDescription}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={restartOnboarding}
              className="gap-2"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{p2.settings.restartOnboarding}</span>
            </Button>
            <AppLink to="/easy-mode" variant="outline" size="md">
              {p2.accountMenu.easyMode}
            </AppLink>
            <AppLink to="/settings" variant="outline" size="md">
              {p2.accountMenu.settings}
            </AppLink>
          </div>
        </div>
        </section>
      </div>
    </div>
  );
}
