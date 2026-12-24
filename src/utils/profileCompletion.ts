import type { ProfileRecord } from '../types/database';
import { calculateProfileCompletion } from './authValidation';

export const PROFILE_COMPLETION_FIELDS = [
  'display_name',
  'phone',
  'province',
  'district',
  'municipality',
  'date_of_birth',
  'emergency_contact_name',
  'emergency_contact_phone',
] as const satisfies ReadonlyArray<keyof ProfileRecord>;

export type ProfileCompletionField = (typeof PROFILE_COMPLETION_FIELDS)[number];

export interface ProfileCompletionDetails {
  percent: number;
  filledCount: number;
  totalCount: number;
  isComplete: boolean;
  missingFields: ProfileCompletionField[];
}

export interface StoredProfileCompletionState {
  lastPercent: number;
  completedAt: string | null;
  notifiedAt: string | null;
}

const STORAGE_KEY_PREFIX = 'swasthyasetu.profile_completion.v1.';

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function getStorageKey(userId: string): string {
  return `${STORAGE_KEY_PREFIX}${userId}`;
}

export function getProfileCompletionDetails(
  profile: Partial<ProfileRecord> | null
): ProfileCompletionDetails {
  const totalCount = PROFILE_COMPLETION_FIELDS.length;
  if (!profile) {
    return {
      percent: 0,
      filledCount: 0,
      totalCount,
      isComplete: false,
      missingFields: [...PROFILE_COMPLETION_FIELDS],
    };
  }

  const missingFields: ProfileCompletionField[] = [];
  let filledCount = 0;

  for (const key of PROFILE_COMPLETION_FIELDS) {
    const val = profile[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      filledCount += 1;
    } else {
      missingFields.push(key);
    }
  }

  const percent = calculateProfileCompletion(profile);
  return {
    percent,
    filledCount,
    totalCount,
    isComplete: percent === 100,
    missingFields,
  };
}

/**
 * Pure state machine deciding whether the one-time profile completion toast should fire.
 * - Never notifies when a user is already at 100% on first observed load (no prior <100% state).
 * - Fires strictly once on the first genuine incomplete -> 100% transition for that user.
 * - Never invents a completion date for pre-existing 100% profiles.
 */
export function evaluateProfileCompletionTransition(params: {
  previous: StoredProfileCompletionState | null;
  nextPercent: number;
  nowIso: string;
}): {
  shouldNotify: boolean;
  nextState: StoredProfileCompletionState;
} {
  const safePercent = Math.max(0, Math.min(100, Math.round(params.nextPercent)));
  const { previous, nowIso } = params;

  if (!previous) {
    if (safePercent === 100) {
      return {
        shouldNotify: false,
        nextState: {
          lastPercent: 100,
          completedAt: null,
          notifiedAt: 'pre_existing',
        },
      };
    }
    return {
      shouldNotify: false,
      nextState: {
        lastPercent: safePercent,
        completedAt: null,
        notifiedAt: null,
      },
    };
  }

  if (safePercent === 100) {
    if (previous.lastPercent < 100 && !previous.notifiedAt) {
      return {
        shouldNotify: true,
        nextState: {
          lastPercent: 100,
          completedAt: nowIso,
          notifiedAt: nowIso,
        },
      };
    }
    return {
      shouldNotify: false,
      nextState: {
        lastPercent: 100,
        completedAt: previous.completedAt,
        notifiedAt: previous.notifiedAt ?? 'pre_existing',
      },
    };
  }

  return {
    shouldNotify: false,
    nextState: {
      lastPercent: safePercent,
      completedAt: null,
      notifiedAt: previous.notifiedAt,
    },
  };
}

export function readStoredProfileCompletion(userId: string | null | undefined): StoredProfileCompletionState | null {
  if (!userId) return null;
  const storage = getSafeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(getStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProfileCompletionState> | null;
    if (!parsed || typeof parsed.lastPercent !== 'number' || !Number.isFinite(parsed.lastPercent)) {
      return null;
    }
    return {
      lastPercent: Math.max(0, Math.min(100, Math.round(parsed.lastPercent))),
      completedAt: typeof parsed.completedAt === 'string' && parsed.completedAt ? parsed.completedAt : null,
      notifiedAt: typeof parsed.notifiedAt === 'string' && parsed.notifiedAt ? parsed.notifiedAt : null,
    };
  } catch {
    return null;
  }
}

export function writeStoredProfileCompletion(
  userId: string | null | undefined,
  state: StoredProfileCompletionState
): void {
  if (!userId) return;
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(getStorageKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota/availability errors
  }
}

export function formatCompletionDate(
  iso: string | null | undefined,
  language: 'en' | 'ne'
): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  try {
    return new Date(parsed).toLocaleDateString(language === 'ne' ? 'ne-NP' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return new Date(parsed).toISOString().slice(0, 10);
  }
}
