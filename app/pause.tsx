import React, { useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useInsteadStore } from '../src/store/useInsteadStore';
import PauseScreen from './index';
import { TargetApp } from '../src/types/instead';

export default function PauseRoute() {
  const params = useLocalSearchParams<{ target?: string; source?: string }>();
  const { startPauseSession } = useInsteadStore();

  useEffect(() => {
    const validTargets: TargetApp[] = ['tiktok', 'shorts', 'reels'];
    const target = validTargets.includes(params.target as TargetApp)
      ? (params.target as TargetApp)
      : 'tiktok';
    const source = params.source === 'widget' ? 'widget' : 'shortcut';
    startPauseSession(source, target);
  }, [params.target, params.source, startPauseSession]);

  return <PauseScreen />;
}
