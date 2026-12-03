import { useInsteadStore } from '../store/useInsteadStore';
import { Alternative, Reason } from '../types/instead';
import { parseCustomTargetUrl } from '../lib/urlParser';
import { cancelTimeboxNudge, scheduleTimeboxNudge } from '../lib/notifications';

// In-memory mock for AsyncStorage
const storageMap: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => storageMap[key] || null),
  setItem: jest.fn(async (key: string, value: string) => {
    storageMap[key] = value;
  }),
  multiSet: jest.fn(async (pairs: [string, string][]) => {
    for (const [k, v] of pairs) {
      storageMap[k] = v;
    }
  }),
  multiGet: jest.fn(async (keys: string[]) => {
    return keys.map((k) => [k, storageMap[k] || null]);
  }),
}));

// Mock notifications
jest.mock('../lib/notifications', () => ({
  cancelTimeboxNudge: jest.fn(async () => {}),
  scheduleTimeboxNudge: jest.fn(async () => 'mock-id'),
  requestNotificationPermissions: jest.fn(async () => true),
}));

describe('useInsteadStore', () => {
  beforeEach(async () => {
    for (const key of Object.keys(storageMap)) {
      delete storageMap[key];
    }
    jest.clearAllMocks();
    await useInsteadStore.getState().initialize();
  });

  it('initializes default data and first pause session', () => {
    const state = useInsteadStore.getState();
    expect(state.isReady).toBe(true);
    expect(state.onboardingCompleted).toBe(false);
    expect(state.reasons.length).toBeGreaterThan(0);
    expect(state.alternatives.length).toBeGreaterThan(0);
    expect(state.activeReason).not.toBeNull();
    expect(state.suggestedAlternatives.length).toBe(3);
    expect(state.activeSessionId).not.toBeNull();
  });

  it('increments promiseStreak upon recordCountdownComplete exactly once per session', () => {
    const { recordCountdownComplete, startPauseSession } = useInsteadStore.getState();
    const streakBefore = useInsteadStore.getState().promiseStreak;

    recordCountdownComplete();
    expect(useInsteadStore.getState().promiseStreak).toBe(streakBefore + 1);

    // Calling it again in the same session should NOT increment again
    recordCountdownComplete();
    expect(useInsteadStore.getState().promiseStreak).toBe(streakBefore + 1);

    // New pause session allows next increment
    startPauseSession('manual', 'tiktok');
    recordCountdownComplete();
    expect(useInsteadStore.getState().promiseStreak).toBe(streakBefore + 2);
  });

  it('records redirected alternative choice and cancels any scheduled notification', async () => {
    const { startPauseSession, chooseAlternative } = useInsteadStore.getState();
    startPauseSession('shortcut', 'reels');

    const stateBefore = useInsteadStore.getState();
    const sessionId = stateBefore.activeSessionId!;
    const altToChoose = stateBefore.suggestedAlternatives[0];
    const initialChosenCount = altToChoose.timesChosen;

    await chooseAlternative(altToChoose.id);

    expect(cancelTimeboxNudge).toHaveBeenCalledWith(sessionId);

    const stateAfter = useInsteadStore.getState();
    const latestSession = stateAfter.sessions[0];

    expect(latestSession.outcome).toBe('redirected');
    expect(latestSession.targetApp).toBe('reels');
    expect(latestSession.triggerSource).toBe('shortcut');
    expect(latestSession.chosenAlternativeId).toBe(altToChoose.id);

    const updatedAlt = stateAfter.alternatives.find((a) => a.id === altToChoose.id);
    expect(updatedAlt?.timesChosen).toBe(initialChosenCount + 1);
  });

  it('counts toward promiseStreak and stats when choosing an alternative before countdown completes without double-counting', async () => {
    const { startPauseSession, chooseAlternative, recordCountdownComplete } =
      useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');

    const stateBefore = useInsteadStore.getState();
    const sessionId = stateBefore.activeSessionId!;
    const streakBefore = stateBefore.promiseStreak;
    const activeReason = stateBefore.activeReason!;
    const altToChoose = stateBefore.suggestedAlternatives[0];
    const altChosenBefore = altToChoose.timesChosen;

    // Choose an alternative immediately before recordCountdownComplete() is called
    await chooseAlternative(altToChoose.id);

    const stateAfterPick = useInsteadStore.getState();
    expect(stateAfterPick.promiseStreak).toBe(streakBefore + 1);
    expect(stateAfterPick.countdownCompletedForSessionId).toBe(sessionId);
    expect(stateAfterPick.sessions[0].outcome).toBe('redirected');
    expect(stateAfterPick.sessions[0].countdownCompleted).toBe(true);

    const updatedReason = stateAfterPick.reasons.find((r) => r.id === activeReason.id)!;
    expect(updatedReason.timesRedirected).toBe(activeReason.timesRedirected + 1);

    const updatedAlt = stateAfterPick.alternatives.find((a) => a.id === altToChoose.id)!;
    expect(updatedAlt.timesChosen).toBe(altChosenBefore + 1);

    // Subsequent countdown completion or another alternative choice in the same session must not double-increment streak
    recordCountdownComplete();
    expect(useInsteadStore.getState().promiseStreak).toBe(streakBefore + 1);

    const secondAlt = stateAfterPick.suggestedAlternatives[1];
    await chooseAlternative(secondAlt.id);
    expect(useInsteadStore.getState().promiseStreak).toBe(streakBefore + 1);
  });

  it('records watch anyway choice with custom target and timebox', async () => {
    const { startPauseSession, chooseWatchAnyway } = useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');

    await chooseWatchAnyway(15, 'shorts');

    const state = useInsteadStore.getState();
    const latestSession = state.sessions[0];

    expect(latestSession.outcome).toBe('watched');
    expect(latestSession.timeboxMinutes).toBe(15);
    expect(latestSession.targetApp).toBe('shorts');
  });

  it('auto-promotes regret reflections with notes to reasons without duplicating and cancels nudge', async () => {
    const { startPauseSession, chooseWatchAnyway, submitCheckIn, toggleReason } =
      useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');
    const sessionId = useInsteadStore.getState().activeSessionId!;
    await chooseWatchAnyway(10);

    const note = 'Turned a 10m limit into 45m and missed dinner.';
    await submitCheckIn(sessionId, 'regret', note);

    expect(cancelTimeboxNudge).toHaveBeenCalledWith(sessionId);

    const state = useInsteadStore.getState();
    const matchingReasons = state.reasons.filter((r) => r.text === note);
    expect(matchingReasons.length).toBe(1);
    expect(matchingReasons[0]?.source).toBe('checkin');

    // Archive it and submit another check-in with same note (case-insensitive) -> unarchives without duplicating
    await toggleReason(matchingReasons[0].id);
    expect(useInsteadStore.getState().reasons.find((r) => r.id === matchingReasons[0].id)?.archived).toBe(true);

    startPauseSession('manual', 'tiktok');
    const sessionId2 = useInsteadStore.getState().activeSessionId!;
    await chooseWatchAnyway(10);
    await submitCheckIn(sessionId2, 'regret', note.toUpperCase());

    const stateAfter2 = useInsteadStore.getState();
    const matchingAfter2 = stateAfter2.reasons.filter(
      (r) => r.text.toLowerCase() === note.toLowerCase()
    );
    expect(matchingAfter2.length).toBe(1);
    expect(matchingAfter2[0].archived).toBe(false);
  });

  it('dismisses check-in and cancels scheduled notification on dismissCheckIn', async () => {
    const { startPauseSession, chooseWatchAnyway, dismissCheckIn } = useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');
    const sessionId = useInsteadStore.getState().activeSessionId!;
    await chooseWatchAnyway(5);

    await dismissCheckIn(sessionId);

    expect(cancelTimeboxNudge).toHaveBeenCalledWith(sessionId);
    const updatedSession = useInsteadStore
      .getState()
      .sessions.find((s) => s.id === sessionId);
    expect(updatedSession?.checkInDismissed).toBe(true);
  });

  it('completes onboarding correctly', async () => {
    const { completeOnboarding } = useInsteadStore.getState();
    expect(useInsteadStore.getState().onboardingCompleted).toBe(false);

    await completeOnboarding();
    expect(useInsteadStore.getState().onboardingCompleted).toBe(true);
  });

  it('allows updating reason text and updates activeReason if active', async () => {
    const state = useInsteadStore.getState();
    const activeId = state.activeReason!.id;

    await state.updateReason(activeId, 'Updated reason text from test');

    const updatedState = useInsteadStore.getState();
    expect(updatedState.activeReason?.text).toBe('Updated reason text from test');
    const reasonInList = updatedState.reasons.find((r) => r.id === activeId);
    expect(reasonInList?.text).toBe('Updated reason text from test');
  });

  it('does not create duplicate PauseSession IDs if multiple choices occur in one pause session', async () => {
    const { startPauseSession, chooseAlternative, chooseWatchAnyway } = useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');

    const stateBefore = useInsteadStore.getState();
    const sessionId = stateBefore.activeSessionId!;
    const activeReasonId = stateBefore.activeReason!.id;
    const reasonShownBefore = stateBefore.reasons.find((r) => r.id === activeReasonId)!.timesShown;
    const firstAlt = stateBefore.suggestedAlternatives[0];

    await chooseAlternative(firstAlt.id);
    await chooseWatchAnyway(10, 'reels');

    const stateAfter = useInsteadStore.getState();
    const matchingSessions = stateAfter.sessions.filter((s) => s.id === sessionId);
    expect(matchingSessions.length).toBe(1);
    expect(matchingSessions[0].outcome).toBe('watched');
    expect(matchingSessions[0].targetApp).toBe('reels');

    const reasonShownAfter = stateAfter.reasons.find((r) => r.id === activeReasonId)!.timesShown;
    expect(reasonShownAfter).toBe(reasonShownBefore + 1);
  });

  it('rebalances reason and alternative stats when switching outcome from redirected to watched', async () => {
    const { startPauseSession, chooseAlternative, chooseWatchAnyway } = useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');

    const state0 = useInsteadStore.getState();
    const activeReasonId = state0.activeReason!.id;
    const firstAltId = state0.suggestedAlternatives[0].id;

    await chooseAlternative(firstAltId);
    const stateRedirected = useInsteadStore.getState();
    const reasonRedirected = stateRedirected.reasons.find((r) => r.id === activeReasonId)!;
    const altChosenCount = stateRedirected.alternatives.find((a) => a.id === firstAltId)!.timesChosen;

    expect(reasonRedirected.timesRedirected).toBeGreaterThan(0);

    // Switch outcome to watched
    await chooseWatchAnyway(10);
    const stateWatched = useInsteadStore.getState();
    const reasonWatched = stateWatched.reasons.find((r) => r.id === activeReasonId)!;
    const altAfterWatched = stateWatched.alternatives.find((a) => a.id === firstAltId)!;

    expect(reasonWatched.timesRedirected).toBe(reasonRedirected.timesRedirected - 1);
    expect(altAfterWatched.timesChosen).toBe(altChosenCount - 1);
  });

  it('deduplicates addReason case-insensitively and unarchives if archived', async () => {
    const stateBefore = useInsteadStore.getState();
    const initialCount = stateBefore.reasons.length;
    const firstReason = stateBefore.reasons[0];

    // Toggle off (archive) the first reason
    await stateBefore.toggleReason(firstReason.id);
    expect(useInsteadStore.getState().reasons.find((r) => r.id === firstReason.id)?.archived).toBe(
      true
    );

    // Re-adding the same text should unarchive it rather than creating a duplicate
    const res = await useInsteadStore.getState().addReason(firstReason.text.toUpperCase());
    expect(res.status).toBe('unarchived');

    const stateAfter = useInsteadStore.getState();
    expect(stateAfter.reasons.length).toBe(initialCount);
    expect(stateAfter.reasons.find((r) => r.id === firstReason.id)?.archived).toBe(false);
  });

  it('strictly prevents duplicate cards when disabling an alternative with limited alternatives', async () => {
    const { alternatives, toggleAlternative } = useInsteadStore.getState();

    // Disable all alternatives except 3
    for (let i = 3; i < alternatives.length; i++) {
      await toggleAlternative(alternatives[i].id);
    }

    const stateWith3 = useInsteadStore.getState();
    const currentSuggested = stateWith3.suggestedAlternatives;
    expect(currentSuggested.length).toBe(3);

    // Disable one of the 3 active ones
    await toggleAlternative(currentSuggested[0].id);

    const stateAfterDisable = useInsteadStore.getState();
    const newSuggested = stateAfterDisable.suggestedAlternatives;

    // Remaining cards should have unique IDs without duplicating cards
    const uniqueIds = new Set(newSuggested.map((s) => s.id));
    expect(uniqueIds.size).toBe(newSuggested.length);
    expect(newSuggested.length).toBe(2);

    // Re-enabling an alternative fills the empty slot up to 3
    await toggleAlternative(currentSuggested[0].id);
    const stateAfterReEnable = useInsteadStore.getState();
    expect(stateAfterReEnable.suggestedAlternatives.length).toBe(3);
    const reEnabledIds = new Set(stateAfterReEnable.suggestedAlternatives.map((s) => s.id));
    expect(reEnabledIds.size).toBe(3);
  });

  it('parses various custom schemes and URLs correctly in urlParser', () => {
    expect(parseCustomTargetUrl('spotify:album:123')).toEqual({ iosScheme: 'spotify:album:123' });
    expect(parseCustomTargetUrl('mailto:hello@example.com')).toEqual({ iosScheme: 'mailto:hello@example.com' });
    expect(parseCustomTargetUrl('tel:123456789')).toEqual({ iosScheme: 'tel:123456789' });
    expect(parseCustomTargetUrl('duolingo://learn')).toEqual({ iosScheme: 'duolingo://learn' });
    expect(parseCustomTargetUrl('https://duolingo.com')).toEqual({ webFallbackUrl: 'https://duolingo.com' });
    expect(parseCustomTargetUrl('chess.com')).toEqual({ webFallbackUrl: 'https://chess.com' });
  });
});
