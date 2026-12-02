import {
  BACKUP_SCHEMA_VERSION,
  createBackupSnapshot,
  mergeBackupData,
  parseAndValidateBackup,
  serializeBackup,
} from '../lib/backup';
import { AppStateData } from '../db/storage';
import { useInsteadStore } from '../store/useInsteadStore';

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

jest.mock('../lib/notifications', () => ({
  cancelTimeboxNudge: jest.fn(async () => {}),
  scheduleTimeboxNudge: jest.fn(async () => 'mock-id'),
  requestNotificationPermissions: jest.fn(async () => true),
}));

function makeSampleState(overrides: Partial<AppStateData> = {}): AppStateData {
  return {
    reasons: [
      {
        id: 'reason_1',
        text: 'Sleep matters more than scrolling.',
        source: 'onboarding',
        timesShown: 3,
        timesRedirected: 2,
        lastShownAt: 1700000000000,
        archived: false,
        createdAt: 1699000000000,
      },
    ],
    alternatives: [
      {
        id: 'alt_1',
        title: 'Language Practice',
        category: 'Study',
        subtitle: '5 mins • Opens Duolingo',
        timeOfDayPref: 'any',
        enabled: true,
        timesSuggested: 4,
        timesChosen: 2,
        lastChosenAt: 1700000000000,
        createdAt: 1699000000000,
      },
    ],
    checklistItems: [
      {
        id: 'chk_1',
        listType: 'flat_todo',
        title: 'Clear desk',
        roomOrArea: 'Desk',
        effort: '5 min',
        completed: false,
        completedAt: null,
        createdAt: 1699000000000,
      },
    ],
    sessions: [
      {
        id: 'sess_1',
        startedAt: 1700000000000,
        triggerSource: 'manual',
        targetApp: 'tiktok',
        countdownCompleted: true,
        reasonId: 'reason_1',
        outcome: 'redirected',
        chosenAlternativeId: 'alt_1',
      },
    ],
    promiseStreak: 5,
    lastShownReasonIds: ['reason_1'],
    lastPromiseKeptDate: null,
    onboardingCompleted: true,
    ...overrides,
  };
}

describe('backup serialization, validation, and merge', () => {
  beforeEach(async () => {
    for (const key of Object.keys(storageMap)) {
      delete storageMap[key];
    }
    jest.clearAllMocks();
    await useInsteadStore.getState().initialize();
  });

  it('round-trips AppStateData through serializeBackup and parseAndValidateBackup', () => {
    const state = makeSampleState();
    const exportedAt = 1700500000000;
    const json = serializeBackup(state, exportedAt);
    const parsed = parseAndValidateBackup(json);

    expect(parsed.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(parsed.appName).toBe('Pause10');
    expect(parsed.exportedAt).toBe(exportedAt);
    expect(parsed.data.promiseStreak).toBe(5);
    expect(parsed.data.reasons).toEqual(state.reasons);
    expect(parsed.data.alternatives).toEqual(state.alternatives);
    expect(parsed.data.checklistItems).toEqual(state.checklistItems);
    expect(parsed.data.sessions).toEqual(state.sessions);
    expect(parsed.data.lastShownReasonIds).toEqual(['reason_1']);
    expect(parsed.data.onboardingCompleted).toBe(true);
  });

  it('rejects invalid JSON, wrong schemaVersion, wrong appName, missing fields, and negative streak', () => {
    expect(() => parseAndValidateBackup('{not json')).toThrow(/invalid JSON/i);

    const valid = createBackupSnapshot(makeSampleState(), 1700500000000);

    expect(() =>
      parseAndValidateBackup(JSON.stringify({ ...valid, schemaVersion: 99 }))
    ).toThrow(/Unsupported backup version/i);

    expect(() =>
      parseAndValidateBackup(JSON.stringify({ ...valid, appName: 'OtherApp' }))
    ).toThrow(/Pause10 backup/i);

    expect(() =>
      parseAndValidateBackup(
        JSON.stringify({
          ...valid,
          data: { ...valid.data, sessions: 'bad' },
        })
      )
    ).toThrow(/sessions/i);

    expect(() =>
      parseAndValidateBackup(
        JSON.stringify({
          ...valid,
          data: { ...valid.data, promiseStreak: -1 },
        })
      )
    ).toThrow(/promiseStreak/i);
  });

  it('merges local and incoming backups without losing stats or duplicating IDs', () => {
    const local = makeSampleState({
      promiseStreak: 4,
      reasons: [
        {
          id: 'reason_1',
          text: 'Sleep matters more than scrolling.',
          source: 'onboarding',
          timesShown: 2,
          timesRedirected: 1,
          lastShownAt: 1700000000000,
          archived: false,
          createdAt: 1699000000000,
        },
      ],
      sessions: [
        {
          id: 'sess_shared',
          startedAt: 1700000000000,
          triggerSource: 'manual',
          targetApp: 'tiktok',
          countdownCompleted: true,
          reasonId: 'reason_1',
          outcome: 'watched',
          timeboxMinutes: 10,
        },
      ],
      checklistItems: [
        {
          id: 'chk_1',
          listType: 'flat_todo',
          title: 'Clear desk',
          effort: '5 min',
          completed: false,
          completedAt: null,
          createdAt: 1699000000000,
        },
      ],
    });

    const incoming = createBackupSnapshot(
      makeSampleState({
        promiseStreak: 9,
        reasons: [
          {
            id: 'reason_1',
            text: 'Sleep matters more than scrolling.',
            source: 'onboarding',
            timesShown: 6,
            timesRedirected: 4,
            lastShownAt: 1700100000000,
            archived: false,
            createdAt: 1699000000000,
          },
          {
            id: 'reason_2',
            text: 'Be present in the evening.',
            source: 'manual',
            timesShown: 1,
            timesRedirected: 1,
            lastShownAt: 1700200000000,
            archived: false,
            createdAt: 1699500000000,
          },
        ],
        sessions: [
          {
            id: 'sess_shared',
            startedAt: 1700000000000,
            triggerSource: 'manual',
            targetApp: 'tiktok',
            countdownCompleted: true,
            reasonId: 'reason_1',
            outcome: 'watched',
            timeboxMinutes: 10,
            checkInRating: 'regret',
            checkInNote: 'Stayed up too late',
          },
          {
            id: 'sess_new',
            startedAt: 1700300000000,
            triggerSource: 'shortcut',
            targetApp: 'reels',
            countdownCompleted: true,
            reasonId: 'reason_2',
            outcome: 'redirected',
            chosenAlternativeId: 'alt_1',
          },
        ],
        checklistItems: [
          {
            id: 'chk_1',
            listType: 'flat_todo',
            title: 'Clear desk',
            effort: '5 min',
            completed: true,
            completedAt: 1700250000000,
            createdAt: 1699000000000,
          },
        ],
      })
    ).data;

    const merged = mergeBackupData(local, incoming);

    expect(merged.promiseStreak).toBe(9);
    expect(merged.reasons).toHaveLength(2);
    const r1 = merged.reasons.find((r) => r.id === 'reason_1')!;
    expect(r1.timesShown).toBe(6);
    expect(r1.timesRedirected).toBe(4);
    expect(r1.lastShownAt).toBe(1700100000000);

    expect(merged.sessions).toHaveLength(2);
    expect(merged.sessions[0].id).toBe('sess_new');
    const sharedSession = merged.sessions.find((s) => s.id === 'sess_shared')!;
    expect(sharedSession.checkInRating).toBe('regret');
    expect(sharedSession.checkInNote).toBe('Stayed up too late');

    expect(merged.checklistItems).toHaveLength(1);
    expect(merged.checklistItems[0].completed).toBe(true);
    expect(merged.checklistItems[0].completedAt).toBe(1700250000000);
  });

  it('imports backup into useInsteadStore in merge and replace modes and persists to AsyncStorage', async () => {
    await useInsteadStore.getState().addReason('Local custom reason');
    const localReasonsBefore = useInsteadStore.getState().reasons.length;

    const incomingSnapshot = createBackupSnapshot(
      makeSampleState({
        promiseStreak: 12,
        reasons: [
          {
            id: 'imported_reason_only',
            text: 'Imported reason from old phone',
            source: 'manual',
            timesShown: 5,
            timesRedirected: 3,
            lastShownAt: 1700000000000,
            archived: false,
            createdAt: 1699000000000,
          },
        ],
        sessions: [
          {
            id: 'imported_sess_1',
            startedAt: 1700400000000,
            triggerSource: 'manual',
            targetApp: 'tiktok',
            countdownCompleted: true,
            reasonId: 'imported_reason_only',
            outcome: 'redirected',
            chosenAlternativeId: 'alt_1',
          },
        ],
      })
    );

    const mergeResult = await useInsteadStore
      .getState()
      .importBackupData(incomingSnapshot.data, 'merge');

    expect(mergeResult.streak).toBe(12);
    expect(mergeResult.reasonsCount).toBe(localReasonsBefore + 1);
    expect(useInsteadStore.getState().sessions.some((s) => s.id === 'imported_sess_1')).toBe(
      true
    );
    expect(storageMap['@instead_streak_v6']).toBe('12');

    const replaceResult = await useInsteadStore
      .getState()
      .importBackupData(incomingSnapshot.data, 'replace');

    expect(replaceResult.reasonsCount).toBe(1);
    expect(replaceResult.sessionsCount).toBe(1);
    expect(useInsteadStore.getState().reasons.map((r) => r.id)).toEqual([
      'imported_reason_only',
    ]);
    expect(JSON.parse(storageMap['@instead_reasons_v6'])).toHaveLength(1);
  });
});
