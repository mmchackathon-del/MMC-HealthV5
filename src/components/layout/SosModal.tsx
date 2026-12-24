import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  Copy,
  LocateFixed,
  PhoneCall,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { sanitizePhoneHref } from '../../utils/facilityUtils';
import type { GeoCoordinates } from '../../utils/geo';
import { Button } from '../ui/Button';

export interface SosModalProps {
  open: boolean;
  onClose: () => void;
}

export function SosModal({ open, onClose }: SosModalProps) {
  const { language, navigate, pushToast, t, p3 } = useApp();
  const { account } = useAuth();
  const isNe = language === 'ne';

  const dialogRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<GeoCoordinates | null>(null);
  const [locError, setLocError] = useState('');
  const [copied, setCopied] = useState(false);

  const emergencyName = account?.profile.emergency_contact_name ?? null;
  const emergencyPhone = account?.profile.emergency_contact_phone ?? null;
  const personalTel = sanitizePhoneHref(emergencyPhone);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleGetCoordinates = () => {
    setLocError('');
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocError(p3.directory.locationUnsupportedError);
      return;
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCoords({
            lat: Number(pos.coords.latitude.toFixed(5)),
            lng: Number(pos.coords.longitude.toFixed(5)),
          });
        },
        () => {
          setLocError(p3.directory.locationDeniedError);
        },
        { enableHighAccuracy: false, timeout: 10000 }
      );
    } catch {
      setLocError(p3.directory.locationUnavailableError);
    }
  };

  const handleCopyCoords = async () => {
    if (!coords) return;
    const text = `${coords.lat}, ${coords.lng}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      pushToast({ title: p3.emergency.coordinatesCopied, tone: 'success' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({ title: text, tone: 'info' });
    }
  };

  const navigateAndClose = (route: Parameters<typeof navigate>[0]) => {
    onClose();
    navigate(route);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sos-modal-heading"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92svh] w-full max-w-xl overflow-y-auto rounded-2xl border border-emergency/40 bg-surface shadow-[var(--cc-shadow-md)]"
      >
        {/* Crimson Emergency Header */}
        <div className="flex items-start justify-between gap-4 bg-gradient-to-r from-brand-strong via-brand to-emergency px-6 py-5 text-on-brand">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wide text-on-brand/90">
                {isNe ? 'तत्काल आपत्कालीन सहायता' : 'Immediate Emergency Assistance'}
              </p>
              <h2 id="sos-modal-heading" className="mt-0.5 font-display text-xl font-bold">
                {isNe ? 'SOS आपत्कालीन विकल्पहरू' : 'Emergency SOS Confirmation'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-on-brand/85 hover:bg-white/15 hover:text-on-brand cursor-pointer cc-transition"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* Safeguard Notice */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emergency/25 bg-emergency-soft/75 p-3.5 text-xs leading-relaxed text-ink">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-emergency" aria-hidden="true" />
            <p>
              {isNe
                ? 'कुनै पनि कल सुरु गर्नु अघि तलको नम्बर पुष्टि गर्नुहोस्। नेपालको राष्ट्रिय एम्बुलेन्स १०२ २४सै घण्टा उपलब्ध छ।'
                : 'Confirm the helpline below before placing a call. Nepal National Ambulance 102 is available nationwide; dialing opens your device phone app.'}
            </p>
          </div>

          {/* Primary 102 Ambulance Card */}
          <div className="flex flex-col gap-4 rounded-2xl border border-emergency/35 bg-surface-subtle/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-emergency">
                {isNe ? 'नेपाल राष्ट्रिय एम्बुलेन्स' : 'Nepal National Ambulance'}
              </p>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-display text-3xl font-bold text-emergency tabular-nums">
                  102
                </span>
                <span className="text-sm font-medium text-ink-secondary">
                  {isNe ? 'निःशुल्क एम्बुलेन्स समन्वय' : 'Emergency Medical Dispatch'}
                </span>
              </div>
            </div>
            <a
              href="tel:102"
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emergency px-5 text-sm font-bold text-white [&_svg]:text-white whitespace-nowrap shadow-[var(--cc-shadow-sm)] hover:bg-emergency-hover cc-transition"
            >
              <PhoneCall className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isNe ? '१०२ मा कल गर्नुहोस्' : 'Call 102 Now'}</span>
            </a>
          </div>

          {/* Secondary Verified National Numbers */}
          <div className="grid grid-cols-2 gap-3">
            <a
              href="tel:100"
              className="flex items-center justify-between rounded-xl border border-border bg-canvas px-4 py-3 hover:border-emergency/40 hover:bg-emergency-soft/40 cc-transition"
            >
              <div>
                <p className="text-xs font-medium text-ink-muted">
                  {isNe ? 'नेपाल प्रहरी' : 'Nepal Police'}
                </p>
                <p className="font-display text-lg font-bold text-ink tabular-nums">100</p>
              </div>
              <PhoneCall className="h-4 w-4 text-emergency" aria-hidden="true" />
            </a>
            <a
              href="tel:101"
              className="flex items-center justify-between rounded-xl border border-border bg-canvas px-4 py-3 hover:border-emergency/40 hover:bg-emergency-soft/40 cc-transition"
            >
              <div>
                <p className="text-xs font-medium text-ink-muted">
                  {isNe ? 'दमकल सेवा' : 'Fire Brigade'}
                </p>
                <p className="font-display text-lg font-bold text-ink tabular-nums">101</p>
              </div>
              <PhoneCall className="h-4 w-4 text-emergency" aria-hidden="true" />
            </a>
          </div>

          {/* Personal Emergency Contact */}
          <div className="rounded-xl border border-border bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-ink-secondary">
                    {p3.emergency.personalContactHeading}
                  </p>
                  {emergencyName && personalTel ? (
                    <p className="text-sm font-semibold text-ink">
                      {emergencyName} · <span className="tabular-nums">{emergencyPhone}</span>
                    </p>
                  ) : (
                    <p className="text-xs text-ink-muted">
                      {isNe
                        ? 'प्रोफाइलमा व्यक्तिगत आपत्कालीन सम्पर्क थप्नुहोस्'
                        : 'Add a trusted family contact in your profile'}
                    </p>
                  )}
                </div>
              </div>
              {emergencyName && personalTel ? (
                <a
                  href={personalTel}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal px-4 text-xs font-semibold text-on-teal hover:bg-teal-hover cc-transition"
                >
                  <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.common.callNow}</span>
                </a>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigateAndClose('/profile/edit')}
                >
                  <span>{isNe ? 'प्रोफाइल खोल्नुहोस्' : 'Update Profile'}</span>
                </Button>
              )}
            </div>
          </div>

          {/* Browser-Only GPS Coordinate Capture */}
          <div className="rounded-xl border border-border bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <LocateFixed className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-ink">
                    {p3.emergency.shareLocationTitle}
                  </p>
                  {coords ? (
                    <p className="font-mono text-xs font-semibold text-brand tabular-nums">
                      {coords.lat}, {coords.lng}
                    </p>
                  ) : (
                    <p className="text-xs text-ink-muted">
                      {isNe
                        ? 'डिस्प्याचरलाई सुनाउन निर्देशांक देखाउनुहोस्'
                        : 'Get your GPS coordinates to read to dispatchers'}
                    </p>
                  )}
                </div>
              </div>
              {coords ? (
                <Button variant="outline" size="sm" onClick={handleCopyCoords}>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{p3.emergency.copyCoordinatesButton}</span>
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={handleGetCoordinates}>
                  <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{p3.emergency.getCoordinatesButton}</span>
                </Button>
              )}
            </div>
            {locError ? <p className="mt-2 text-xs text-warning">{locError}</p> : null}
          </div>

          {/* Navigation Shortcuts */}
          <div className="flex flex-col gap-2.5 border-t border-border pt-4 sm:flex-row">
            <Button
              variant="primary"
              size="md"
              className="flex-1"
              onClick={() => navigateAndClose('/emergency')}
            >
              <span>
                {isNe ? 'पूर्ण आपत्कालीन केन्द्र खोल्नुहोस्' : 'Open Emergency & SOS Center'}
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="md"
              className="flex-1"
              onClick={() => navigateAndClose('/hospitals?nearby=1')}
            >
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>{p3.emergency.nearbyHospitalsCta}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
