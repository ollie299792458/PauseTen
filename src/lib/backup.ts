import type { AppStateData } from '../db/storage';
import type {
  Alternative,
  ChecklistItem,
  PauseSession,
  Reason,
} from '../types/instead';

export const BACKUP_SCHEMA_VERSION = 1 as const;

export interface BackupDataPayload {
  reasons: Reason[];
  alternatives: Alternative[];
  checklistItems: ChecklistItem[];
  sessions: PauseSession[];
  promiseStreak: number;
  lastShownReasonIds: string[];
  onboardingCompleted: boolean;
}

export interface BackupSnapshot {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  appName: 'Pause10';
  exportedAt: number;
  data: BackupDataPayload;
}

export function createBackupSnapshot(
  data: AppStateData,
  exportedAt: number = Date.now()
): BackupSnapshot {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appName: 'Pause10',
    exportedAt,
    data: {
      reasons: data.reasons,
      alternatives: data.alternatives,
      checklistItems: data.checklistItems,
      sessions: data.sessions,
      promiseStreak: data.promiseStreak,
      lastShownReasonIds: data.lastShownReasonIds,
      onboardingCompleted: data.onboardingCompleted,
    },
  };
}

export function serializeBackup(
  data: AppStateData,
  exportedAt: number = Date.now()
): string {
  return JSON.stringify(createBackupSnapshot(data, exportedAt), null, 2);
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validateIdItems<T extends { id: string }>(
  items: unknown,
  fieldName: string,
  extraCheck?: (item: Record<string, unknown>, index: number) => void
): T[] {
  if (!Array.isArray(items)) {
    throw new Error(`Invalid backup: "${fieldName}" must be an array.`);
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!isPlainObject(item) || typeof item.id !== 'string' || item.id.length === 0) {
      throw new Error(`Invalid backup: "${fieldName}[${i}]" is missing a valid string "id".`);
    }
    if (extraCheck) {
      extraCheck(item, i);
    }
  }
  return items as T[];
}

export function parseAndValidateBackup(rawJson: string): BackupSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Could not read backup file: invalid JSON format.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Invalid backup file: expected a JSON object.');
  }

  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup version (${String(parsed.schemaVersion)}). Expected version ${BACKUP_SCHEMA_VERSION}.`
    );
  }

  if (parsed.appName !== 'Pause10') {
    throw new Error('This file does not appear to be a Pause10 backup.');
  }

  if (typeof parsed.exportedAt !== 'number' || !Number.isFinite(parsed.exportedAt)) {
    throw new Error('Invalid backup: missing or invalid "exportedAt" timestamp.');
  }

  if (!isPlainObject(parsed.data)) {
    throw new Error('Invalid backup: missing "data" payload.');
  }

  const d = parsed.data;

  const reasons = validateIdItems<Reason>(d.reasons, 'reasons', (item, i) => {
    if (typeof item.text !== 'string') {
      throw new Error(`Invalid backup: "reasons[${i}].text" must be a string.`);
    }
  });

  const alternatives = validateIdItems<Alternative>(d.alternatives, 'alternatives', (item, i) => {
    if (typeof item.title !== 'string') {
      throw new Error(`Invalid backup: "alternatives[${i}].title" must be a string.`);
    }
  });

  const checklistItems = validateIdItems<ChecklistItem>(
    d.checklistItems,
    'checklistItems',
    (item, i) => {
      if (typeof item.title !== 'string') {
        throw new Error(`Invalid backup: "checklistItems[${i}].title" must be a string.`);
      }
    }
  );

  const sessions = validateIdItems<PauseSession>(d.sessions, 'sessions', (item, i) => {
    if (typeof item.startedAt !== 'number' || !Number.isFinite(item.startedAt)) {
      throw new Error(`Invalid backup: "sessions[${i}].startedAt" must be a number.`);
    }
  });

  if (
    typeof d.promiseStreak !== 'number' ||
    !Number.isFinite(d.promiseStreak) ||
    !Number.isInteger(d.promiseStreak) ||
    d.promiseStreak < 0
  ) {
    throw new Error('Invalid backup: "promiseStreak" must be a non-negative integer.');
  }

  if (
    !Array.isArray(d.lastShownReasonIds) ||
    !d.lastShownReasonIds.every((id) => typeof id === 'string')
  ) {
    throw new Error('Invalid backup: "lastShownReasonIds" must be an array of strings.');
  }

  if (typeof d.onboardingCompleted !== 'boolean') {
    throw new Error('Invalid backup: "onboardingCompleted" must be a boolean.');
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appName: 'Pause10',
    exportedAt: parsed.exportedAt,
    data: {
      reasons,
      alternatives,
      checklistItems,
      sessions,
      promiseStreak: d.promiseStreak,
      lastShownReasonIds: d.lastShownReasonIds,
      onboardingCompleted: d.onboardingCompleted,
    },
  };
}

function maxNullableTimestamp(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

function mergeSession(local: PauseSession, incoming: PauseSession): PauseSession {
  const localHasCheckIn = Boolean(
    local.checkInRating || local.checkInNote || local.checkInDismissed
  );
  const incomingHasCheckIn = Boolean(
    incoming.checkInRating || incoming.checkInNote || incoming.checkInDismissed
  );

  const primary = incomingHasCheckIn && !localHasCheckIn ? incoming : local;
  const secondary = primary === local ? incoming : local;

  return {
    ...secondary,
    ...primary,
    countdownCompleted: local.countdownCompleted || incoming.countdownCompleted,
    outcome: primary.outcome ?? secondary.outcome,
    chosenAlternativeId: primary.chosenAlternativeId ?? secondary.chosenAlternativeId,
    timeboxMinutes: primary.timeboxMinutes ?? secondary.timeboxMinutes,
    checkInRating: primary.checkInRating ?? secondary.checkInRating,
    checkInNote: primary.checkInNote ?? secondary.checkInNote,
    checkInDismissed: primary.checkInDismissed ?? secondary.checkInDismissed,
  };
}

export function mergeBackupData(
  local: AppStateData,
  incoming: BackupDataPayload
): AppStateData {
  // Sessions: union by id, prefer check-in data, sort newest first
  const sessionMap = new Map<string, PauseSession>();
  for (const s of local.sessions) {
    sessionMap.set(s.id, s);
  }
  for (const s of incoming.sessions) {
    const existing = sessionMap.get(s.id);
    sessionMap.set(s.id, existing ? mergeSession(existing, s) : s);
  }
  const mergedSessions = Array.from(sessionMap.values()).sort(
    (a, b) => b.startedAt - a.startedAt
  );

  // Reasons: union by id, keep max stats and latest lastShownAt
  const reasonMap = new Map<string, Reason>();
  for (const r of local.reasons) {
    reasonMap.set(r.id, r);
  }
  for (const r of incoming.reasons) {
    const existing = reasonMap.get(r.id);
    if (!existing) {
      reasonMap.set(r.id, r);
    } else {
      reasonMap.set(r.id, {
        ...existing,
        timesShown: Math.max(existing.timesShown, r.timesShown),
        timesRedirected: Math.max(existing.timesRedirected, r.timesRedirected),
        lastShownAt: maxNullableTimestamp(existing.lastShownAt, r.lastShownAt),
      });
    }
  }
  const mergedReasons = Array.from(reasonMap.values());

  // Alternatives: union by id, keep max stats and latest lastChosenAt
  const altMap = new Map<string, Alternative>();
  for (const a of local.alternatives) {
    altMap.set(a.id, a);
  }
  for (const a of incoming.alternatives) {
    const existing = altMap.get(a.id);
    if (!existing) {
      altMap.set(a.id, a);
    } else {
      altMap.set(a.id, {
        ...existing,
        timesSuggested: Math.max(existing.timesSuggested, a.timesSuggested),
        timesChosen: Math.max(existing.timesChosen, a.timesChosen),
        lastChosenAt: maxNullableTimestamp(existing.lastChosenAt, a.lastChosenAt),
      });
    }
  }
  const mergedAlternatives = Array.from(altMap.values());

  // Checklist items: union by id, prefer completed if either is completed
  const checklistMap = new Map<string, ChecklistItem>();
  for (const item of local.checklistItems) {
    checklistMap.set(item.id, item);
  }
  for (const item of incoming.checklistItems) {
    const existing = checklistMap.get(item.id);
    if (!existing) {
      checklistMap.set(item.id, item);
    } else {
      const completed = existing.completed || item.completed;
      checklistMap.set(item.id, {
        ...existing,
        completed,
        completedAt: completed
          ? maxNullableTimestamp(existing.completedAt, item.completedAt)
          : null,
      });
    }
  }
  const mergedChecklist = Array.from(checklistMap.values());

  // Unique union of lastShownReasonIds capped at 4
  const mergedLastShown: string[] = [];
  for (const id of [...local.lastShownReasonIds, ...incoming.lastShownReasonIds]) {
    if (!mergedLastShown.includes(id)) {
      mergedLastShown.push(id);
    }
    if (mergedLastShown.length >= 4) break;
  }

  return {
    reasons: mergedReasons,
    alternatives: mergedAlternatives,
    checklistItems: mergedChecklist,
    sessions: mergedSessions,
    promiseStreak: Math.max(local.promiseStreak, incoming.promiseStreak),
    lastShownReasonIds: mergedLastShown,
    lastPromiseKeptDate: local.lastPromiseKeptDate ?? null,
    onboardingCompleted: local.onboardingCompleted || incoming.onboardingCompleted,
  };
}
