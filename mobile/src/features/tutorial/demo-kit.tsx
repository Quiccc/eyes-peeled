import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import type { DailyWord, Difficulty, Submission } from '@/api/types';
import { MAX_POINTS } from '@/lib/combo';

/** Shared by the How to play demos (demos.tsx, snap-demo.tsx). */

/**
 * Shows `children` at full width and shrinks it to fit the height this frame gets, keeping it centred. Nothing
 * inside can be pressed or focused.
 */
export function DemoFrame({ children }: { children: ReactNode }) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const scale = box > 0 && content > box ? box / content : 1;
  return (
    <View
      style={styles.frame}
      onLayout={(e: LayoutChangeEvent) => setBox(e.nativeEvent.layout.height)}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <View
        style={[styles.content, { opacity: content > 0 ? 1 : 0, transform: [{ scale }] }]}
        onLayout={(e: LayoutChangeEvent) => setContent(e.nativeEvent.layout.height)}>
        {children}
      </View>
    </View>
  );
}

export function useSampleWords(): DailyWord[] {
  const { t, i18n } = useTranslation();
  const word = (difficulty: Exclude<Difficulty, 'expert'>, i: number, submission: Submission | null): DailyWord => ({
    id: `tutorial-${difficulty}`,
    difficulty,
    word: t(`tutorial.sample.${difficulty}`).toLocaleUpperCase(i18n.language),
    maxPoints: MAX_POINTS[difficulty],
    foundCount: [42, 17, 3][i],
    firstFoundAt: null,
    status: submission ? 'found' : 'open',
    submission,
  });
  return [word('easy', 0, null), word('medium', 1, null), word('hard', 2, null)];
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  content: {
    width: '100%',
  },
});
