import { useEffect, useMemo, useState } from 'react';
import { HelpCircle, Search, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchPublishedCmsFaqs } from '../lib/adminService';
import type { CmsFaqRecord } from '../types/database';
import type { FaqContentItem } from '../i18n/types';
import { filterFaqEntries, type FaqCategory } from '../utils/validation';
import { FaqAccordion } from '../components/shared/FaqAccordion';
import { PageHeader } from '../components/shared/PageHeader';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';

const FAQ_CATEGORIES: readonly FaqCategory[] = [
  'all',
  'general',
  'appointments',
  'privacy',
  'emergency',
  'roadmap',
] as const;

export function FaqPage() {
  const { t, language } = useApp();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FaqCategory>('all');
  const [cmsFaqs, setCmsFaqs] = useState<CmsFaqRecord[]>([]);

  useEffect(() => {
    void fetchPublishedCmsFaqs().then((res) => {
      if (res.ok && res.data) setCmsFaqs(res.data);
    });
  }, []);

  const allFaqs = useMemo(() => {
    const mappedCms: FaqContentItem[] = cmsFaqs.map((item) => ({
      id: `cms-${item.id}`,
      category: item.category,
      question: language === 'ne' ? item.question_ne : item.question_en,
      answer: language === 'ne' ? item.answer_ne : item.answer_en,
      relatedRoute: (item.related_route ?? undefined) as FaqContentItem['relatedRoute'],
      relatedLabel:
        language === 'ne'
          ? item.related_label_ne ?? undefined
          : item.related_label_en ?? undefined,
    }));
    return [...mappedCms, ...t.faqSection.items];
  }, [cmsFaqs, language, t.faqSection.items]);

  const filtered = useMemo(
    () => filterFaqEntries(allFaqs, query, category),
    [allFaqs, query, category]
  );

  const resetFilters = () => {
    setQuery('');
    setCategory('all');
  };

  return (
    <div>
      <PageHeader
        variant="crimson"
        maxWidth="max-w-4xl"
        icon={<HelpCircle className="h-5 w-5" aria-hidden="true" />}
        kicker={t.nav.faq}
        title={t.faqSection.pageHeading}
        description={t.faqSection.pageDescription}
      />

      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <section className="space-y-5 rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)] sm:p-6">
          <div>
            <label htmlFor="faq-search" className="block text-sm font-medium text-ink">
              {t.faqSection.searchLabel}
            </label>
            <div className="relative mt-2">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                id="faq-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t.faqSection.searchPlaceholder}
                className="min-h-12 w-full rounded-xl border border-border-strong bg-canvas pl-10 pr-11 text-base text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
              />
              {query ? (
                <button
                  type="button"
                  aria-label={t.common.clear}
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <div role="group" aria-label={t.faqSection.categoryLabel} className="flex flex-wrap gap-2">
            {FAQ_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(cat)}
                  className={`min-h-10 rounded-xl border px-4 text-sm font-semibold cursor-pointer cc-transition ${
                    active
                      ? 'border-brand bg-brand text-white shadow-xs'
                      : 'border-border-strong bg-white text-black hover:bg-surface-subtle'
                  }`}
                >
                  {t.faqSection.categories[cat]}
                </button>
              );
            })}
          </div>
        </section>

        <section className="mt-8" aria-live="polite">
        {filtered.length > 0 ? (
          <FaqAccordion items={filtered} defaultOpenId={filtered[0]?.id} />
        ) : (
          <EmptyState
            title={t.faqSection.emptyTitle}
            description={t.faqSection.emptyDescription}
            action={
              <Button variant="outline" size="sm" onClick={resetFilters}>
                {t.faqSection.resetFilters}
              </Button>
            }
          />
        )}
        </section>
      </div>
    </div>
  );
}
