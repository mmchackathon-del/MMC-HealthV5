import React from 'react';

export interface PageHeaderProps {
  kicker?: string;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  variant?: 'crimson' | 'neutral';
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  maxWidth?: 'max-w-4xl' | 'max-w-5xl' | 'max-w-6xl' | 'max-w-7xl';
}

export function PageHeader({
  kicker,
  title,
  description,
  icon,
  variant = 'neutral',
  actions,
  meta,
  maxWidth = 'max-w-7xl',
}: PageHeaderProps) {
  const isCrimson = variant === 'crimson';

  return (
    <section
      className={
        isCrimson
          ? 'border-b border-brand-strong/20 bg-gradient-to-br from-brand-strong via-brand to-emergency text-on-brand'
          : 'border-b border-border bg-surface'
      }
    >
      <div className={`mx-auto ${maxWidth} px-4 py-8 sm:px-6 lg:px-8 lg:py-11`}>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            {(kicker || icon) && (
              <div className="flex items-center gap-2.5">
                {icon ? (
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      isCrimson
                        ? 'bg-white/15 text-on-brand'
                        : 'bg-brand-soft text-brand'
                    }`}
                  >
                    {icon}
                  </span>
                ) : null}
                {kicker ? (
                  <p
                    className={`text-sm font-semibold ${
                      isCrimson ? 'text-on-brand/90' : 'text-brand'
                    }`}
                  >
                    {kicker}
                  </p>
                ) : null}
              </div>
            )}
            <h1
              className={`mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl ${
                isCrimson ? 'text-on-brand' : 'text-ink'
              }`}
            >
              {title}
            </h1>
            {description ? (
              <p
                className={`mt-3 max-w-2xl text-base leading-relaxed ${
                  isCrimson ? 'text-on-brand/90' : 'text-ink-secondary'
                }`}
              >
                {description}
              </p>
            ) : null}
            {meta ? <div className="mt-4">{meta}</div> : null}
          </div>
          {actions ? (
            <div className="flex flex-wrap items-center gap-3 lg:shrink-0">{actions}</div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
