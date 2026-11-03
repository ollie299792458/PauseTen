import { useInsteadStore } from '../store/useInsteadStore';
import { Alternative, Reason } from '../types/instead';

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

describe('useInsteadStore', () => {
  beforeEach(async () => {
    for (const key of Object.keys(storageMap)) {
      delete storageMap[key];
    }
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

  it('increments timesSuggested on suggested alternatives', () => {
    const state = useInsteadStore.getState();
    const suggested = state.suggestedAlternatives;
    for (const alt of suggested) {
      const storedAlt = state.alternatives.find((a) => a.id === alt.id);
      expect(storedAlt?.timesSuggested).toBeGreaterThanOrEqual(1);
    }
  });

  it('records redirected alternative choice with matching startedAt and targetApp', async () => {
    const { startPauseSession, chooseAlternative } = useInsteadStore.getState();
    startPauseSession('shortcut', 'reels');

    const stateBefore = useInsteadStore.getState();
    const altToChoose = stateBefore.suggestedAlternatives[0];
    const initialChosenCount = altToChoose.timesChosen;

    await chooseAlternative(altToChoose.id);

    const stateAfter = useInsteadStore.getState();
    const latestSession = stateAfter.sessions[0];

    expect(latestSession.outcome).toBe('redirected');
    expect(latestSession.targetApp).toBe('reels');
    expect(latestSession.triggerSource).toBe('shortcut');
    expect(latestSession.chosenAlternativeId).toBe(altToChoose.id);

    const updatedAlt = stateAfter.alternatives.find((a) => a.id === altToChoose.id);
    expect(updatedAlt?.timesChosen).toBe(initialChosenCount + 1);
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

  it('auto-promotes regret reflections with notes to reasons', async () => {
    const { startPauseSession, chooseWatchAnyway, submitCheckIn } = useInsteadStore.getState();
    startPauseSession('manual', 'tiktok');
    const sessionId = useInsteadStore.getState().activeSessionId!;
    await chooseWatchAnyway(10);

    const note = 'Turned a 10m limit into 45m and missed dinner.';
    await submitCheckIn(sessionId, 'regret', note);

    const state = useInsteadStore.getState();
    const matchingReason = state.reasons.find((r) => r.text === note);
    expect(matchingReason).toBeDefined();
    expect(matchingReason?.source).toBe('checkin');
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
});
