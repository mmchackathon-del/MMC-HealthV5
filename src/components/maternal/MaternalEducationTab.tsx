import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  MATERNAL_EDUCATION_TOPICS,
  type MaternalEducationCategory,
} from '../../data/maternalEducation';
import { filterMaternalEducation } from '../../utils/maternalUtils';

export function MaternalEducationTab() {
  const { language, p6 } = useApp();
  const [eduFilter, setEduFilter] = useState<MaternalEducationCategory | 'all'>('all');

  const filteredEdu = useMemo(
    () => filterMaternalEducation(MATERNAL_EDUCATION_TOPICS, eduFilter),
    [eduFilter]
  );

  return (
    <section className="space-y-6">
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-semibold text-ink">{p6.education.heading}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-muted">
            {p6.education.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEduFilter('all')}
            className={`min-h-9 rounded-lg border px-3 text-xs font-medium cursor-pointer cc-transition ${
              eduFilter === 'all'
                ? 'border-brand bg-brand-soft text-brand-strong'
                : 'border-border bg-surface text-ink-secondary hover:bg-surface-subtle'
            }`}
          >
            {p6.education.allFilter}
          </button>
          {(Object.keys(p6.education.categories) as MaternalEducationCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setEduFilter(cat)}
              className={`min-h-9 rounded-lg border px-3 text-xs font-medium cursor-pointer cc-transition ${
                eduFilter === cat
                  ? 'border-brand bg-brand-soft text-brand-strong'
                  : 'border-border bg-surface text-ink-secondary hover:bg-surface-subtle'
              }`}
            >
              {p6.education.categories[cat]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {filteredEdu.map((topic) => {
          const title = language === 'ne' ? topic.titleNe : topic.titleEn;
          const summary = language === 'ne' ? topic.summaryNe : topic.summaryEn;
          const points = language === 'ne' ? topic.keyPointsNe : topic.keyPointsEn;
          const isUrgent = topic.category === 'urgent_warning';

          return (
            <article
              key={topic.id}
              className={`flex flex-col rounded-xl border p-5 sm:p-6 ${
                isUrgent
                  ? 'border-emergency/35 bg-emergency-soft/60'
                  : 'border-border bg-surface'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold uppercase tracking-wide ${
                    isUrgent ? 'text-emergency' : 'text-teal'
                  }`}
                >
                  {p6.education.categories[topic.category]}
                </span>
                <span className="text-xs text-ink-muted">
                  {p6.education.reviewedLabel}: {topic.reviewedOn}
                </span>
              </div>
              <h3 className="mt-2 text-lg font-semibold text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{summary}</p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-secondary">
                {points.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
              <div className="mt-auto pt-4 text-xs text-ink-muted">
                <span className="font-medium text-ink">{p6.education.sourceLabel}:</span>{' '}
                <a
                  href={topic.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-brand hover:underline"
                >
                  <span>{topic.sourceName}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
