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
  loadInitialAppData,
  persistAlternatives,
  persistChecklistItems,
  persistLastShownReasonIds,
  persistOnboardingCompleted,
  persistReasons,
  persistSessions,
  persistStreak,
} from '../db/storage';
import { selectBestReason } from '../features/pause/selectReason';
import { selectAlternatives } from '../features/pause/selectAlternatives';
import { parseCustomTargetUrl } from '../lib/urlParser';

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
  addReason: (text: string) => Promise<void>;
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

    // Increment timesSuggested for the selected alternatives
    const suggestedIds = new Set(alts.map((a) => a.id));
    const nextAlternatives = alternatives.map((a) =>
      suggestedIds.has(a.id) ? { ...a, timesSuggested: a.timesSuggested + 1 } : a
    );
    const updatedAlts = alts.map((a) => ({ ...a, timesSuggested: a.timesSuggested + 1 }));

    const nextLastShown = reason
      ? [reason.id, ...lastShownReasonIds.filter((id) => id !== reason.id)].slice(0, 4)
      : lastShownReasonIds;

    set({
      activeReason: reason,
      suggestedAlternatives: updatedAlts,
      alternatives: nextAlternatives,
      activeSessionId: sessionId,
      activeSessionStartedAt: Date.now(),
      activeTriggerSource: triggerSource,
      activeTargetApp: targetApp,
      lastShownReasonIds: nextLastShown,
    });

    persistAlternatives(nextAlternatives);
    persistLastShownReasonIds(nextLastShown);
  },

  shuffleAlternatives: () => {
    const { alternatives, suggestedAlternatives } = get();
    const currentIds = suggestedAlternatives.map((a) => a.id);
    const nextAlts = selectAlternatives(alternatives, 3, new Date(), currentIds);
    const nextIds = new Set(nextAlts.map((a) => a.id));

    // Increment timesSuggested for the newly shuffled alternatives
    const nextAlternatives = alternatives.map((a) =>
      nextIds.has(a.id) ? { ...a, timesSuggested: a.timesSuggested + 1 } : a
    );
    const updatedNextAlts = nextAlts.map((a) => ({
      ...a,
      timesSuggested: a.timesSuggested + 1,
    }));

    set({ suggestedAlternatives: updatedNextAlts, alternatives: nextAlternatives });
    persistAlternatives(nextAlternatives);
  },

  recordCountdownComplete: () => {
    const { promiseStreak } = get();
    const nextStreak = promiseStreak + 1;
    set({ promiseStreak: nextStreak });
    persistStreak(nextStreak);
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
    const alreadyLogged = sessions.some((s) => s.id === sessionId);

    // 1. Update or insert session without creating duplicate session IDs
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

    const nextSessions = alreadyLogged
      ? sessions.map((s) => (s.id === sessionId ? session : s))
      : [session, ...sessions];

    // 2. Increment stats (only increment reason shown/redirected once per pause session)
    const nextReasons = alreadyLogged
      ? reasons
      : reasons.map((r) =>
          r.id === activeReason?.id
            ? {
                ...r,
                timesShown: r.timesShown + 1,
                timesRedirected: r.timesRedirected + 1,
                lastShownAt: Date.now(),
              }
            : r
        );

    const nextAlternatives = alternatives.map((a) =>
      a.id === alternativeId
        ? { ...a, timesChosen: a.timesChosen + 1, lastChosenAt: Date.now() }
        : a
    );
    const nextSuggested = suggestedAlternatives.map(
      (s) => nextAlternatives.find((a) => a.id === s.id) || s
    );

    set({
      sessions: nextSessions,
      reasons: nextReasons,
      alternatives: nextAlternatives,
      suggestedAlternatives: nextSuggested,
    });
    await Promise.all([
      persistSessions(nextSessions),
      persistReasons(nextReasons),
      persistAlternatives(nextAlternatives),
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
    } = get();

    const finalTarget = targetApp || activeTargetApp || 'tiktok';
    const sessionId = activeSessionId || `sess_${Date.now()}`;
    const alreadyLogged = sessions.some((s) => s.id === sessionId);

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

    const nextSessions = alreadyLogged
      ? sessions.map((s) => (s.id === sessionId ? session : s))
      : [session, ...sessions];
    const nextReasons = alreadyLogged
      ? reasons
      : reasons.map((r) =>
          r.id === activeReason?.id
            ? { ...r, timesShown: r.timesShown + 1, lastShownAt: Date.now() }
            : r
        );

    set({ sessions: nextSessions, reasons: nextReasons });
    await Promise.all([persistSessions(nextSessions), persistReasons(nextReasons)]);
  },

  submitCheckIn: async (sessionId: string, rating, note) => {
    const { sessions, reasons } = get();
    const updatedSessions = sessions.map((s) =>
      s.id === sessionId ? { ...s, checkInRating: rating, checkInNote: note } : s
    );

    let nextReasons = [...reasons];
    // If the user had regret and wrote a note, auto-promote it to a first-principles reason!
    if (rating === 'regret' && note && note.trim().length > 6) {
      const newReason: Reason = {
        id: `reason_checkin_${Date.now()}`,
        text: note.trim(),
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

    set({ sessions: updatedSessions, reasons: nextReasons });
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
    if (!trimmed) return;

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
      }
      return;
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

    // If the active reason was just archived (or there was no active reason), refresh it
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

    // Refresh suggested alternatives if an enabled one was toggled off or fewer than 3 were shown
    let nextSuggested = suggestedAlternatives.map(
      (s) => nextAlternatives.find((a) => a.id === s.id) || s
    );
    const enabledCount = nextAlternatives.filter((a) => a.enabled).length;
    if (
      nextSuggested.some((s) => !s.enabled) ||
      (nextSuggested.length < 3 && enabledCount > nextSuggested.length)
    ) {
      nextSuggested = selectAlternatives(nextAlternatives, 3);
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
    const nextSuggested =
      suggestedAlternatives.length < 3
        ? selectAlternatives(nextAlternatives, 3)
        : suggestedAlternatives;

    set({ alternatives: nextAlternatives, suggestedAlternatives: nextSuggested });
    await persistAlternatives(nextAlternatives);
  },

  deleteAlternative: async (id: string) => {
    const { alternatives, suggestedAlternatives } = get();
    const nextAlternatives = alternatives.filter((a) => a.id !== id);

    let nextSuggested = suggestedAlternatives.filter((s) => s.id !== id);
    if (nextSuggested.length < 3 && nextAlternatives.length >= 3) {
      nextSuggested = selectAlternatives(nextAlternatives, 3);
    }

    set({ alternatives: nextAlternatives, suggestedAlternatives: nextSuggested });
    await persistAlternatives(nextAlternatives);
  },
}));
