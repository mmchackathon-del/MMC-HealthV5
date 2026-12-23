import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { isSpeechSynthesisSupported, speakText, stopSpeaking } from '../../utils/speech';

export function ReadAloudButton({
  text,
  label,
  className = '',
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const { language, p2, pushToast } = useApp();
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const handleToggle = () => {
    if (!isSpeechSynthesisSupported()) {
      pushToast({ title: p2.easyMode.speechUnsupported, tone: 'info' });
      return;
    }
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const ok = speakText(text, language);
    if (!ok) {
      pushToast({ title: p2.easyMode.speechUnsupported, tone: 'info' });
      return;
    }
    setSpeaking(true);
    window.setTimeout(() => setSpeaking(false), Math.max(2500, text.length * 60));
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-pressed={speaking}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border-strong bg-white px-4 text-sm font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cursor-pointer cc-transition whitespace-nowrap shrink-0 ${className}`}
    >
      {speaking ? (
        <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span>
        {speaking ? p2.easyMode.stopReadingButton : (label ?? p2.easyMode.readAloudButton)}
      </span>
    </button>
  );
}
