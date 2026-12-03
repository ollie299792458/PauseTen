import { create } from 'zustand';
import {
  Alternative,
  AlternativeCategory,
  ChecklistItem,
  ChecklistListType,
  EffortTag,
  PauseSession,
  Reason,
  TargetApp,
  TimeOfDayPref,
} from '../types/instead';
import {
  AppStateData,
  loadInitialAppData,
  persistAlternatives,
  persistChecklistItems,
  persistFullAppData,
  persistLastShownReasonIds,
  persistOnboardingCompleted,
  persistReasons,
  persistSessions,
  persistStreak,
} from '../db/storage';
import { selectBestReason } from '../features/pause/selectReason';
import { selectAlternatives } from '../features/pause/selectAlternatives';
import { parseCustomTargetUrl } from '../lib/urlParser';
import { cancelTimeboxNudge } from '../lib/notifications';
import { BackupDataPayload, mergeBackupData } from '../lib/backup';

interface InsteadState {
  isReady: boolean;
  onboardingCompleted: boolean;
  reasons: Reason[];
  alternatives: Alternative[];
  checklistItems: ChecklistItem[];
  sessions: PauseSession[];
  promiseStreak: number;

  // Active pause session state
  activeReason: Reason | null;
  suggestedAlternatives: Alternative[];
  activeSessionId: string | null;
  countdownCompletedForSessionId: string | null;
  activeSessionStartedAt: number;
  activeTriggerSource: 'manual' | 'shortcut' | 'widget';
  activeTargetApp: TargetApp;
  lastShownReasonIds: string[];

  // Actions
  initialize: (
    triggerSource?: 'manual' | 'shortcut' | 'widget',
    targetApp?: TargetApp
  ) => Promise<void>;
  completeOnboarding: () => Promise<void>;
  startPauseSession: (
    triggerSource?: 'manual' | 'shortcut' | 'widget',
    targetApp?: TargetApp
  ) => void;
  setActiveTargetApp: (targetApp: TargetApp) => void;
  shuffleAlternatives: () => void;
  recordCountdownComplete: () => void;
  chooseAlternative: (alternativeId: string) => Promise<void>;
  chooseWatchAnyway: (timeboxMinutes: number, targetApp?: TargetApp) => Promise<void>;
  submitCheckIn: (
    sessionId: string,
    rating: 'worth_it' | 'neutral' | 'regret',
    note?: string
  ) => Promise<void>;
  dismissCheckIn: (sessionId: string) => Promise<void>;

  // Checklist Actions
  addChecklistItem: (
    title: string,
    listType: ChecklistListType,
    effort: EffortTag,
    roomOrArea?: string
  ) => Promise<void>;
  toggleChecklistItem: (id: string) => Promise<void>;
  deleteChecklistItem: (id: string) => Promise<void>;

  // Reason & Alternative management
  addReason: (text: string) => Promise<{ status: 'added' | 'unarchived' | 'exists' }>;
  updateReason: (id: string, text: string) => Promise<void>;
  toggleReason: (id: string) => Promise<void>;
  deleteReason: (id: string) => Promise<void>;
  toggleAlternative: (id: string) => Promise<void>;
  updateAlternativeTarget: (
    id: string,
    updates: {
      title?: string;
      category?: AlternativeCategory;
      timeOfDayPref?: TimeOfDayPref;
      selectedPresetId?: string;
      iosScheme?: string;
      androidPackage?: string;
      webFallbackUrl?: string;
      subtitle?: string;
    }
  ) => Promise<void>;
  addAlternative: (
    title: string,
    category: AlternativeCategory,
    subtitle?: string,
    linkUrl?: string,
    timeOfDayPref?: TimeOfDayPref
  ) => Promise<void>;
  deleteAlternative: (id: string) => Promise<void>;

  // Backup & Restore
  getBackupData: () => AppStateData;
  importBackupData: (
    incoming: BackupDataPayload,
    mode: 'merge' | 'replace'
  ) => Promise<{ sessionsCount: number; reasonsCount: number; streak: number }>;
}

export const useInsteadStore = create<InsteadState>((set, get) => ({
  isReady: false,
  onboardingCompleted: false,
  reasons: [],
  alternatives: [],
  checklistItems: [],
  sessions: [],
  promiseStreak: 0,
  activeReason: null,
  suggestedAlternatives: [],
  activeSessionId: null,
  countdownCompletedForSessionId: null,
  activeSessionStartedAt: Date.now(),
  activeTriggerSource: 'manual',
  activeTargetApp: 'tiktok',
  lastShownReasonIds: [],

  initialize: async (triggerSource = 'manual', targetApp = 'tiktok') => {
    const data = await loadInitialAppData();
    set({
      isReady: true,
      onboardingCompleted: data.onboardingCompleted,
      reasons: data.reasons,
      alternatives: data.alternatives,
      checklistItems: data.checklistItems,
      sessions: data.sessions,
      promiseStreak: data.promiseStreak,
      lastShownReasonIds: data.lastShownReasonIds || [],
    });
    get().startPauseSession(triggerSource, targetApp);
  },

  completeOnboarding: async () => {
    set({ onboardingCompleted: true });
    await persistOnboardingCompleted(true);
  },

  setActiveTargetApp: (targetApp: TargetApp) => {
    set({ activeTargetApp: targetApp });
  },

  startPauseSession: (triggerSource = 'manual', targetApp = 'tiktok') => {
    const { reasons, alternatives, lastShownReasonIds } = get();
    const reason = selectBestReason(reasons, lastShownReasonIds);
    const alts = selectAlternatives(alternatives, 3);
    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const nextLastShown = reason
      ? [reason.id, ...lastShownReasonIds.filter((id) => id !== reason.id)].slice(0, 4)
      : lastShownReasonIds;

    set({
      activeReason: reason,
      suggestedAlternatives: alts,
      activeSessionId: sessionId,
      activeSessionStartedAt: Date.now(),
      activeTriggerSource: triggerSource,
      activeTargetApp: targetApp,
      lastShownReasonIds: nextLastShown,
    });

    persistLastShownReasonIds(nextLastShown);
  },

  shuffleAlternatives: () => {
    const { alternatives, suggestedAlternatives } = get();
    const currentIds = suggestedAlternatives.map((a) => a.id);
    const nextAlts = selectAlternatives(alternatives, 3, new Date(), currentIds);

    set({ suggestedAlternatives: nextAlts });
  },

  recordCountdownComplete: () => {
    const { activeSessionId, countdownCompletedForSessionId, promiseStreak } = get();
    // Only increment once per active session
    if (activeSessionId && countdownCompletedForSessionId !== activeSessionId) {
      const nextStreak = promiseStreak + 1;
      set({
        countdownCompletedForSessionId: activeSessionId,
        promiseStreak: nextStreak,
      });
      persistStreak(nextStreak);
    }
  },

  chooseAlternative: async (alternativeId: string) => {
    const {
      activeSessionId,
      activeSessionStartedAt,
      activeTriggerSource,
      activeTargetApp,
      activeReason,
      sessions,
      reasons,
      alternatives,
      suggestedAlternatives,
    } = get();

    const sessionId = activeSessionId || `sess_${Date.now()}`;
    const previousSession = sessions.find((s) => s.id === sessionId);

    // Cancel any scheduled timebox notification for this session since user chose an alternative!
    await cancelTimeboxNudge(sessionId);

    // 1. Update or insert session
    const session: PauseSession = {
      id: sessionId,
      startedAt: activeSessionStartedAt || Date.now(),
      triggerSource: activeTriggerSource || 'manual',
      targetApp: activeTargetApp || 'tiktok',
      countdownCompleted: true,
      reasonId: activeReason?.id || '',
      outcome: 'redirected',
      chosenAlternativeId: alternativeId,
    };

    const nextSessions = previousSession
      ? sessions.map((s) => (s.id === sessionId ? session : s))
      : [session, ...sessions];

    // 2. Adjust reason stats accurately
    const nextReasons = reasons.map((r) => {
      if (r.id !== activeReason?.id) return r;
      if (!previousSession) {
        return {
          ...r,
          timesShown: r.timesShown + 1,
          timesRedirected: r.timesRedirected + 1,
          lastShownAt: Date.now(),
        };
      }
      if (previousSession.outcome === 'watched') {
        return {
          ...r,
          timesRedirected: r.timesRedirected + 1,
        };
      }
      return r;
    });

    // 3. Increment timesSuggested on suggested alternatives and timesChosen on the pick
    const suggestedIds = new Set(suggestedAlternatives.map((s) => s.id));
    const nextAlternatives = alternatives.map((a) => {
      const isSuggested = !previousSession && suggestedIds.has(a.id);
      const isChosen = a.id === alternativeId;
      const wasChosenBefore = previousSession?.chosenAlternativeId === a.id;

      let timesSuggested = a.timesSuggested + (isSuggested ? 1 : 0);
      let timesChosen = a.timesChosen;

      if (isChosen && !wasChosenBefore) {
        timesChosen += 1;
      } else if (!isChosen && wasChosenBefore) {
        timesChosen = Math.max(0, timesChosen - 1);
      }

      return {
        ...a,
        timesSuggested,
        timesChosen,
        lastChosenAt: isChosen ? Date.now() : a.lastChosenAt,
      };
    });

    const nextSuggested = suggestedAlternatives.map(
      (s) => nextAlternatives.find((a) => a.id === s.id) || s
    );

    // If streak was not already counted by countdown completion (e.g. early alternative pick), count it here
    const { promiseStreak, countdownCompletedForSessionId } = get();
    const streakAlreadyCounted = countdownCompletedForSessionId === sessionId || !!previousSession;
    const nextStreak = streakAlreadyCounted ? promiseStreak : promiseStreak + 1;

    set({
      sessions: nextSessions,
      reasons: nextReasons,
      alternatives: nextAlternatives,
      suggestedAlternatives: nextSuggested,
      promiseStreak: nextStreak,
      countdownCompletedForSessionId: sessionId,
    });

    await Promise.all([
      persistSessions(nextSessions),
      persistReasons(nextReasons),
      persistAlternatives(nextAlternatives),
      persistStreak(nextStreak),
    ]);
  },

  chooseWatchAnyway: async (timeboxMinutes: number, targetApp?: TargetApp) => {
    const {
      activeSessionId,
      activeSessionStartedAt,
      activeTriggerSource,
      activeTargetApp,
      activeReason,
      sessions,
      reasons,
      alternatives,
      suggestedAlternatives,
      promiseStreak,
    } = get();

    const finalTarget = targetApp || activeTargetApp || 'tiktok';
    const sessionId = activeSessionId || `sess_${Date.now()}`;
    const previousSession = sessions.find((s) => s.id === sessionId);

    const session: PauseSession = {
      id: sessionId,
      startedAt: activeSessionStartedAt || Date.now(),
      triggerSource: activeTriggerSource || 'manual',
      targetApp: finalTarget,
      countdownCompleted: true,
      reasonId: activeReason?.id || '',
      outcome: 'watched',
      timeboxMinutes,
    };

    const nextSessions = previousSession
      ? sessions.map((s) => (s.id === sessionId ? session : s))
      : [session, ...sessions];

    // Adjust reason stats accurately
    const nextReasons = reasons.map((r) => {
      if (r.id !== activeReason?.id) return r;
      if (!previousSession) {
        return {
          ...r,
          timesShown: r.timesShown + 1,
          lastShownAt: Date.now(),
        };
      }
      if (previousSession.outcome === 'redirected') {
        return {
          ...r,
          timesRedirected: Math.max(0, r.timesRedirected - 1),
        };
      }
      return r;
    });

    // If changing from redirected to watched, decrement previously chosen alternative count
    let nextAlternatives = alternatives;
    if (previousSession?.outcome === 'redirected' && previousSession.chosenAlternativeId) {
      nextAlternatives = alternatives.map((a) =>
        a.id === previousSession.chosenAlternativeId
          ? { ...a, timesChosen: Math.max(0, a.timesChosen - 1) }
          : a
      );
    } else if (!previousSession) {
      // First session log: record timesSuggested on the 3 alternatives
      const suggestedIds = new Set(suggestedAlternatives.map((s) => s.id));
      nextAlternatives = alternatives.map((a) =>
        suggestedIds.has(a.id) ? { ...a, timesSuggested: a.timesSuggested + 1 } : a
      );
    }

    const nextSuggested = suggestedAlternatives.map(
      (s) => nextAlternatives.find((a) => a.id === s.id) || s
    );

    // If streak was not already counted by countdown completion (e.g. bypassed), count it here
    const { countdownCompletedForSessionId } = get();
    const streakAlreadyCounted = countdownCompletedForSessionId === sessionId || !!previousSession;
    const nextStreak = streakAlreadyCounted ? promiseStreak : promiseStreak + 1;

    set({
      sessions: nextSessions,
      reasons: nextReasons,
      alternatives: nextAlternatives,
      suggestedAlternatives: nextSuggested,
      promiseStreak: nextStreak,
      countdownCompletedForSessionId: sessionId,
    });

    await Promise.all([
      persistSessions(nextSessions),
      persistReasons(nextReasons),
      persistAlternatives(nextAlternatives),
      persistStreak(nextStreak),
    ]);
  },

  submitCheckIn: async (sessionId: string, rating, note) => {
    const { sessions, reasons } = get();
    await cancelTimeboxNudge(sessionId);

    const updatedSessions = sessions.map((s) =>
      s.id === sessionId ? { ...s, checkInRating: rating, checkInNote: note } : s
    );

    let nextReasons = [...reasons];
    if (rating === 'regret' && note && note.trim().length > 6) {
      const trimmedNote = note.trim();
      const existing = reasons.find(
        (r) => r.text.trim().toLowerCase() === trimmedNote.toLowerCase()
      );
      if (existing) {
        if (existing.archived) {
          nextReasons = reasons.map((r) =>
            r.id === existing.id ? { ...r, archived: false } : r
          );
          await persistReasons(nextReasons);
        }
      } else {
        const newReason: Reason = {
          id: `reason_checkin_${Date.now()}`,
          text: trimmedNote,
          source: 'checkin',
          timesShown: 0,
          timesRedirected: 0,
          lastShownAt: null,
          archived: false,
          createdAt: Date.now(),
        };
        nextReasons = [newReason, ...nextReasons];
        await persistReasons(nextReasons);
      }
    }

    set({ sessions: updatedSessions, reasons: nextReasons });
    await persistSessions(updatedSessions);
  },

  dismissCheckIn: async (sessionId: string) => {
    const { sessions } = get();
    await cancelTimeboxNudge(sessionId);
    const updatedSessions = sessions.map((s) =>
      s.id === sessionId ? { ...s, checkInDismissed: true } : s
    );
    set({ sessions: updatedSessions });
    await persistSessions(updatedSessions);
  },

  addChecklistItem: async (title, listType, effort, roomOrArea) => {
    const { checklistItems } = get();
    const newItem: ChecklistItem = {
      id: `chk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      listType,
      title: title.trim(),
      effort,
      roomOrArea: roomOrArea || (listType === 'flat_todo' ? 'Home' : 'General'),
      completed: false,
      completedAt: null,
      createdAt: Date.now(),
    };
    const nextList = [newItem, ...checklistItems];
    set({ checklistItems: nextList });
    await persistChecklistItems(nextList);
  },

  toggleChecklistItem: async (id: string) => {
    const { checklistItems } = get();
    const nextList = checklistItems.map((item) =>
      item.id === id
        ? { ...item, completed: !item.completed, completedAt: !item.completed ? Date.now() : null }
        : item
    );
    set({ checklistItems: nextList });
    await persistChecklistItems(nextList);
  },

  deleteChecklistItem: async (id: string) => {
    const { checklistItems } = get();
    const nextList = checklistItems.filter((i) => i.id !== id);
    set({ checklistItems: nextList });
    await persistChecklistItems(nextList);
  },

  addReason: async (text: string) => {
    const { reasons, activeReason } = get();
    const trimmed = text.trim();
    if (!trimmed) return { status: 'exists' };

    const existing = reasons.find(
      (r) => r.text.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      if (existing.archived) {
        const nextReasons = reasons.map((r) =>
          r.id === existing.id ? { ...r, archived: false } : r
        );
        set({
          reasons: nextReasons,
          activeReason: activeReason || { ...existing, archived: false },
        });
        await persistReasons(nextReasons);
        return { status: 'unarchived' };
      }
      return { status: 'exists' };
    }

    const newReason: Reason = {
      id: `reason_manual_${Date.now()}`,
      text: trimmed,
      source: 'manual',
      timesShown: 0,
      timesRedirected: 0,
      lastShownAt: null,
      archived: false,
      createdAt: Date.now(),
    };
    const nextReasons = [newReason, ...reasons];
    set({
      reasons: nextReasons,
      activeReason: activeReason || newReason,
    });
    await persistReasons(nextReasons);
    return { status: 'added' };
  },

  updateReason: async (id: string, text: string) => {
    const { reasons, activeReason } = get();
    const nextReasons = reasons.map((r) =>
      r.id === id ? { ...r, text: text.trim() } : r
    );
    const updatedActiveReason =
      activeReason?.id === id ? { ...activeReason, text: text.trim() } : activeReason;

    set({ reasons: nextReasons, activeReason: updatedActiveReason });
    await persistReasons(nextReasons);
  },

  toggleReason: async (id: string) => {
    const { reasons, activeReason, lastShownReasonIds } = get();
    const nextReasons = reasons.map((r) =>
      r.id === id ? { ...r, archived: !r.archived } : r
    );

    const toggled = nextReasons.find((r) => r.id === id);
    let newActiveReason = activeReason;
    if (!activeReason || (activeReason.id === id && toggled?.archived)) {
      newActiveReason = selectBestReason(nextReasons, lastShownReasonIds);
    }

    set({ reasons: nextReasons, activeReason: newActiveReason });
    await persistReasons(nextReasons);
  },

  deleteReason: async (id: string) => {
    const { reasons, activeReason, lastShownReasonIds } = get();
    const nextReasons = reasons.filter((r) => r.id !== id);

    let newActiveReason = activeReason;
    if (activeReason?.id === id) {
      newActiveReason = selectBestReason(nextReasons, lastShownReasonIds);
    }

    set({ reasons: nextReasons, activeReason: newActiveReason });
    await persistReasons(nextReasons);
  },

  toggleAlternative: async (id: string) => {
    const { alternatives, suggestedAlternatives } = get();
    const nextAlternatives = alternatives.map((a) =>
      a.id === id ? { ...a, enabled: !a.enabled } : a
    );

    // Keep existing suggested cards where enabled, only fill slot if disabled
    let nextSuggested = suggestedAlternatives.map(
      (s) => nextAlternatives.find((a) => a.id === s.id) || s
    );

    const remainingValid = nextSuggested.filter((s) => s.enabled);
    if (remainingValid.length < 3) {
      const needed = 3 - remainingValid.length;
      const replacements = selectAlternatives(
        nextAlternatives,
        needed,
        new Date(),
        remainingValid.map((r) => r.id),
        false // strict exclusion: do NOT duplicate already shown cards
      );
      nextSuggested = [...remainingValid, ...replacements].slice(0, 3);
    } else {
      nextSuggested = remainingValid.slice(0, 3);
    }

    set({ alternatives: nextAlternatives, suggestedAlternatives: nextSuggested });
    await persistAlternatives(nextAlternatives);
  },

  updateAlternativeTarget: async (id, updates) => {
    const { alternatives, suggestedAlternatives } = get();
    const nextAlternatives = alternatives.map((a) =>
      a.id === id ? { ...a, ...updates } : a
    );

    const nextSuggested = suggestedAlternatives.map(
      (s) => nextAlternatives.find((a) => a.id === s.id) || s
    );

    set({ alternatives: nextAlternatives, suggestedAlternatives: nextSuggested });
    await persistAlternatives(nextAlternatives);
  },

  addAlternative: async (title, category, subtitle, linkUrl, timeOfDayPref = 'any') => {
    const { alternatives, suggestedAlternatives } = get();
    const trimmedTitle = title.trim();
    const trimmedSubtitle = subtitle?.trim() || 'Custom alternative';
    const { iosScheme, webFallbackUrl } = parseCustomTargetUrl(linkUrl);

    const newAlt: Alternative = {
      id: `alt_custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: trimmedTitle,
      category,
      subtitle: trimmedSubtitle,
      iosScheme,
      webFallbackUrl,
      timeOfDayPref,
      enabled: true,
      timesSuggested: 0,
      timesChosen: 0,
      lastChosenAt: null,
      createdAt: Date.now(),
    };

    const nextAlternatives = [newAlt, ...alternatives];
    let nextSuggested = suggestedAlternatives;
    if (suggestedAlternatives.length < 3) {
      const remainingIds = suggestedAlternatives.map((s) => s.id);
      const fills = selectAlternatives(
        nextAlternatives,
        3 - suggestedAlternatives.length,
        new Date(),
        remainingIds,
        false // strict exclusion
      );
      nextSuggested = [...suggestedAlternatives, ...fills];
    }

    set({ alternatives: nextAlternatives, suggestedAlternatives: nextSuggested });
    await persistAlternatives(nextAlternatives);
  },

  deleteAlternative: async (id: string) => {
    const { alternatives, suggestedAlternatives } = get();
    const nextAlternatives = alternatives.filter((a) => a.id !== id);

    let nextSuggested = suggestedAlternatives.filter((s) => s.id !== id);
    if (nextSuggested.length < 3 && nextAlternatives.some((a) => a.enabled)) {
      const needed = 3 - nextSuggested.length;
      const replacements = selectAlternatives(
        nextAlternatives,
        needed,
        new Date(),
        nextSuggested.map((s) => s.id),
        false // strict exclusion
      );
      nextSuggested = [...nextSuggested, ...replacements].slice(0, 3);
    }

    set({ alternatives: nextAlternatives, suggestedAlternatives: nextSuggested });
    await persistAlternatives(nextAlternatives);
  },

  getBackupData: (): AppStateData => {
    const {
      reasons,
      alternatives,
      checklistItems,
      sessions,
      promiseStreak,
      lastShownReasonIds,
      onboardingCompleted,
    } = get();
    return {
      reasons,
      alternatives,
      checklistItems,
      sessions,
      promiseStreak,
      lastShownReasonIds,
      lastPromiseKeptDate: null,
      onboardingCompleted,
    };
  },

  importBackupData: async (incoming, mode) => {
    const nextData: AppStateData =
      mode === 'merge'
        ? mergeBackupData(get().getBackupData(), incoming)
        : {
            reasons: incoming.reasons,
            alternatives: incoming.alternatives,
            checklistItems: incoming.checklistItems,
            sessions: incoming.sessions,
            promiseStreak: incoming.promiseStreak,
            lastShownReasonIds: incoming.lastShownReasonIds,
            lastPromiseKeptDate: null,
            onboardingCompleted: incoming.onboardingCompleted,
          };

    await persistFullAppData(nextData);

    const activeReason = selectBestReason(nextData.reasons, nextData.lastShownReasonIds);
    const suggestedAlternatives = selectAlternatives(nextData.alternatives, 3);

    set({
      reasons: nextData.reasons,
      alternatives: nextData.alternatives,
      checklistItems: nextData.checklistItems,
      sessions: nextData.sessions,
      promiseStreak: nextData.promiseStreak,
      lastShownReasonIds: nextData.lastShownReasonIds,
      onboardingCompleted: nextData.onboardingCompleted,
      activeReason,
      suggestedAlternatives,
    });

    return {
      sessionsCount: nextData.sessions.length,
      reasonsCount: nextData.reasons.length,
      streak: nextData.promiseStreak,
    };
  },
}));
