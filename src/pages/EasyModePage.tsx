import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  HelpCircle,
  Mic,
  MicOff,
  PhoneCall,
  SlidersHorizontal,
  Stethoscope,
  ToggleLeft,
  ToggleRight,
  AlertCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AppLink, Button } from '../components/ui/Button';
import { AccessibleModal } from '../components/ui/Overlay';
import { ReadAloudButton } from '../components/shared/ReadAloudButton';
import { PageHeader } from '../components/shared/PageHeader';
import { isSpeechRecognitionSupported, startVoiceInput } from '../utils/speech';

const ACTION_ICONS: Record<string, typeof PhoneCall> = {
  em: PhoneCall,
  hosp: Building2,
  doc: Stethoscope,
  tour: Compass,
  help: HelpCircle,
  set: SlidersHorizontal,
};

export function EasyModePage() {
  const { easyMode, setEasyMode, language, p2, pushToast } = useApp();
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const recognitionSupported = isSpeechRecognitionSupported();

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
    };
  }, []);

  const handleToggleEasyMode = () => {
    if (easyMode) {
      setConfirmExitOpen(true);
    } else {
      setEasyMode(true);
      pushToast({ title: p2.settings.easyModeOn, tone: 'success' });
    }
  };

  const handleConfirmExit = () => {
    setEasyMode(false);
    setConfirmExitOpen(false);
    pushToast({ title: p2.settings.easyModeOff, tone: 'info' });
  };

  const handleVoiceToggle = () => {
    if (!recognitionSupported) {
      setVoiceError(p2.easyMode.voiceUnsupported);
      return;
    }

    if (listening) {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      setListening(false);
      return;
    }

    setVoiceError('');
    setTranscript('');
    setListening(true);

    const stop = startVoiceInput({
      language,
      onResult: (text) => {
        setTranscript(text);
      },
      onError: (message) => {
        setVoiceError(message);
        setListening(false);
        stopVoiceRef.current = null;
      },
      onEnd: () => {
        setListening(false);
        stopVoiceRef.current = null;
      },
    });

    if (!stop) {
      setListening(false);
    } else {
      stopVoiceRef.current = stop;
    }
  };

  const pageReadAloudText = `${p2.easyMode.pageTitle}. ${p2.easyMode.pageSubtitle}. ${p2.easyMode.emergencyTitle}. ${p2.easyMode.emergencyDesc}`;

  return (
    <div>
      <PageHeader
        variant="crimson"
        maxWidth="max-w-5xl"
        icon={<Compass className="h-5 w-5" aria-hidden="true" />}
        kicker={p2.accountMenu.easyMode}
        title={p2.easyMode.pageTitle}
        description={p2.easyMode.pageSubtitle}
        actions={
          <>
            <ReadAloudButton text={pageReadAloudText} />
            <Button
              type="button"
              variant={easyMode ? 'glass' : 'surface'}
              size="lg"
              onClick={handleToggleEasyMode}
            >
              {easyMode ? (
                <ToggleRight className="h-5 w-5 shrink-0" aria-hidden="true" />
              ) : (
                <ToggleLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
              )}
              <span>{easyMode ? p2.easyMode.disableLabel : p2.easyMode.enableLabel}</span>
            </Button>
          </>
        }
      />

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <section
          aria-labelledby="easy-emergency-heading"
          className="rounded-2xl border border-emergency/35 bg-emergency-soft p-6 shadow-[var(--cc-shadow-sm)] sm:p-8"
        >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <h2
              id="easy-emergency-heading"
              className="flex items-center gap-2.5 font-display text-2xl font-bold text-ink"
            >
              <PhoneCall className="h-6 w-6 shrink-0 text-emergency" aria-hidden="true" />
              <span>{p2.easyMode.emergencyTitle}</span>
            </h2>
            <p className="mt-2 text-base leading-relaxed text-ink-muted">
              {p2.easyMode.emergencyDesc}
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:shrink-0">
            <a
              href="tel:102"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emergency px-5 text-base font-bold text-white [&_svg]:text-white whitespace-nowrap shadow-[var(--cc-shadow-sm)] hover:bg-emergency-hover cc-transition"
            >
              <PhoneCall className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{p2.easyMode.emergencyButton}</span>
            </a>
            <AppLink to="/emergency" variant="outline" size="md">
              <span>{p2.easyMode.actions[0]?.title ?? 'Emergency Numbers'}</span>
            </AppLink>
          </div>
        </div>
      </section>

      <section aria-label={p2.easyMode.pageTitle} className="mt-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {p2.easyMode.actions.map((action) => {
            const Icon = ACTION_ICONS[action.id] ?? Compass;
            const isEmergency = action.id === 'em';
            return (
              <AppLink
                key={action.id}
                to={action.route}
                variant="plain"
                className="flex min-h-[104px] w-full items-start gap-4 rounded-2xl border border-border bg-surface p-5 text-left shadow-[var(--cc-shadow-sm)] hover:border-brand/40 hover:bg-surface-subtle"
              >
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                    isEmergency
                      ? 'bg-emergency-soft text-emergency'
                      : 'bg-brand-soft text-brand'
                  }`}
                >
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-lg font-bold text-ink">
                    {action.title}
                  </span>
                  <span className="mt-1 block text-sm font-normal leading-relaxed text-ink-muted">
                    {action.description}
                  </span>
                </span>
              </AppLink>
            );
          })}
        </div>
      </section>

      <section className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
            <Mic className="h-5 w-5 text-brand" aria-hidden="true" />
            <span>{p2.easyMode.voiceInputTitle}</span>
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            {p2.easyMode.voiceInputDesc}
          </p>

          <div className="mt-5">
            {recognitionSupported ? (
              <Button
                type="button"
                variant={listening ? 'emergency' : 'primary'}
                size="lg"
                onClick={handleVoiceToggle}
                aria-pressed={listening}
                className="gap-2"
              >
                {listening ? (
                  <MicOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Mic className="h-5 w-5" aria-hidden="true" />
                )}
                <span>
                  {listening ? p2.easyMode.voiceStopButton : p2.easyMode.voiceStartButton}
                </span>
              </Button>
            ) : (
              <p className="rounded-lg border border-border bg-surface-subtle px-4 py-3 text-sm text-ink-muted">
                {p2.easyMode.voiceUnsupported}
              </p>
            )}
          </div>

          {voiceError ? (
            <p
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-emergency/40 bg-emergency-soft px-4 py-3 text-sm text-ink"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-emergency" aria-hidden="true" />
              <span>{voiceError}</span>
            </p>
          ) : null}

          {transcript ? (
            <div className="mt-4 rounded-lg border border-border bg-surface-subtle px-4 py-3">
              <p className="text-xs font-semibold text-ink-muted">{p2.easyMode.voiceResultLabel}</p>
              <p className="mt-1 text-base font-medium text-ink">{transcript}</p>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
              <HelpCircle className="h-5 w-5 text-brand" aria-hidden="true" />
              <span>{p2.easyMode.supportTitle}</span>
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              {p2.easyMode.supportDesc}
            </p>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <AppLink to="/help" variant="primary" size="lg">
              {p2.easyMode.supportButton}
            </AppLink>
            <AppLink to="/contact" variant="outline" size="lg">
              {p2.accountMenu.contact}
            </AppLink>
          </div>
        </div>
      </section>

      <AccessibleModal
        open={confirmExitOpen}
        onClose={() => setConfirmExitOpen(false)}
        title={p2.easyMode.confirmExitTitle}
      >
        <p className="text-base leading-relaxed text-ink-muted">{p2.easyMode.confirmExitBody}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" size="md" onClick={() => setConfirmExitOpen(false)}>
            {p2.easyMode.confirmNo}
          </Button>
          <Button type="button" variant="primary" size="md" onClick={handleConfirmExit}>
            {p2.easyMode.confirmYes}
          </Button>
        </div>
      </AccessibleModal>
      </div>
    </div>
  );
}
