import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';

import { GOLD, INK, SHADOW, Sparkle } from '@/components/illustrations/art-kit';
import { ThumbsUpBadge } from '@/components/illustrations/hunt-art';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { Shutter, ViewfinderCorners } from '@/features/hunt/camera-capture';
import { HuntTopBar, PhotoFrame, ScanBand } from '@/features/hunt/hunt-layout';
import { ScoreCard } from '@/features/hunt/score-card';
import { DemoFrame, useSampleWords } from '@/features/tutorial/demo-kit';
import { useTheme } from '@/hooks/use-theme';
import { MAX_POINTS } from '@/lib/combo';

/** The mini hunt's steps and how long each one shows (ms). */
type Step = 'aim' | 'snap' | 'check' | 'found';
const STEPS: readonly { step: Step; ms: number }[] = [
  { step: 'aim', ms: 1800 },
  { step: 'snap', ms: 400 },
  { step: 'check', ms: 1600 },
  { step: 'found', ms: 2700 },
];
/** Room under the photo for the shutter, the "Looking for…" line or the score card, so nothing moves. */
const SLOT_HEIGHT = 200;

/**
 * Card 2 of How to play: a hunt in miniature, on a loop, built from the hunt screens' own parts. Aim at the
 * word (viewfinder and shutter), snap (flash), the check (scan band), then the find (green frame, thumbs-up
 * sticker, score card). Under Reduce Motion it shows the find only.
 */
export function SnapDemo() {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduced = useReducedMotion();
  const [easy] = useSampleWords();
  const [index, setIndex] = useState(reduced ? 3 : 0);
  // Counts the finds shown, so each loop's score card mounts fresh and plays its count-up again.
  const [loop, setLoop] = useState(0);
  const flash = useSharedValue(0);
  const press = useSharedValue(1);
  const step = STEPS[index].step;

  useEffect(() => {
    if (reduced) return;
    const timer = setTimeout(() => {
      const next = (index + 1) % STEPS.length;
      if (STEPS[next].step === 'found') setLoop((l) => l + 1);
      setIndex(next);
    }, STEPS[index].ms);
    return () => clearTimeout(timer);
  }, [index, reduced]);

  useEffect(() => {
    if (step !== 'snap') return;
    press.value = withSequence(withTiming(0.92, { duration: 90 }), withTiming(1, { duration: 160 }));
    flash.value = withSequence(withTiming(0.9, { duration: 80 }), withTiming(0, { duration: 320 }));
  }, [step, flash, press]);

  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const aiming = step === 'aim' || step === 'snap';

  return (
    <DemoFrame>
      <View style={styles.stage}>
        <HuntTopBar word={easy} />
        <PhotoFrame
          borderColor={step === 'found' ? theme.success : theme.border}
          badge={step === 'found' ? <ThumbsUpBadge /> : null}
          overlay={
            <>
              {aiming && (
                <View style={styles.live}>
                  <View style={styles.corners}>
                    <ViewfinderCorners />
                  </View>
                </View>
              )}
              {step === 'check' && <ScanBand />}
              <Animated.View style={[StyleSheet.absoluteFill, styles.flash, flashStyle]} />
            </>
          }>
          <SampleMug />
        </PhotoFrame>
        <View style={styles.slot}>
          {aiming && (
            <Animated.View style={pressStyle}>
              <Shutter />
            </Animated.View>
          )}
          {step === 'check' && (
            <ThemedText type="subtitle" style={styles.center}>
              {t('hunt.looking', { word: easy.word })}
            </ThemedText>
          )}
          {step === 'found' && (
            <ScoreCard key={loop} quiet title={t('hunt.niceFind')} points={MAX_POINTS.easy} comboPoints={0} rank={1} />
          )}
        </View>
      </View>
    </DemoFrame>
  );
}

/** The sample "photo": a steaming mug on a table, drawn like the app's illustrations. Fills the photo (cropped). */
function SampleMug() {
  const theme = useTheme();
  return (
    <Svg width="100%" height="100%" viewBox="0 0 200 160" preserveAspectRatio="xMidYMid slice" stroke={INK} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={-200} y={124} width={600} height={100} fill={theme.backgroundElement} stroke="none" />
      <Path d="M-200 124h600" fill="none" strokeWidth={3} />
      <Ellipse cx={98} cy={128} rx={46} ry={7} fill={SHADOW} stroke="none" />
      <Path d="M132 72h10a16 16 0 0 1 0 32h-10" fill="none" strokeWidth={6} />
      <Path d="M58 60h78v52a14 14 0 0 1-14 14H72a14 14 0 0 1-14-14z" fill="#FFFFFF" strokeWidth={5} />
      <Rect x={58} y={80} width={78} height={12} fill={theme.tint} strokeWidth={0} />
      <Path d="M58 80h78M58 92h78" fill="none" strokeWidth={3} />
      <Ellipse cx={97} cy={60} rx={39} ry={6} fill="#8A5A36" strokeWidth={4} />
      <Path d="M82 46q-6-8 0-16t0-16M98 44q-6-8 0-16t0-16M114 46q-6-8 0-16t0-16" fill="none" strokeWidth={3.5} opacity={0.45} />
      <Sparkle x={160} y={34} />
      <Path d="M30 40l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill={GOLD} strokeWidth={1.5} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  stage: {
    gap: Spacing.three,
  },
  live: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: 'rgba(20,16,12,0.18)',
  },
  corners: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    margin: Spacing.four,
  },
  flash: {
    backgroundColor: '#FFFFFF',
  },
  slot: {
    height: SLOT_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    textAlign: 'center',
  },
});
