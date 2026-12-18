import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentHeight, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { FriendsDemo, HuntDemo, ScoreDemo, SnapDemo } from '@/features/tutorial/demos';
import { useTheme } from '@/hooks/use-theme';
import { COMBO_BONUS, MAX_POINTS } from '@/lib/combo';
import { useFormat } from '@/lib/format';
import { goBack } from '@/lib/navigation';
import { markTutorialSeen } from '@/lib/tutorial';

/** `id` names the title and body in the catalogs (tutorial.cards.<id>). */
type Card = { id: 'hunt' | 'snap' | 'score' | 'friends'; Demo: ComponentType };

const CARDS: readonly Card[] = [
  { id: 'hunt', Demo: HuntDemo },
  { id: 'snap', Demo: SnapDemo },
  { id: 'score', Demo: ScoreDemo },
  { id: 'friends', Demo: FriendsDemo },
];

/**
 * How to play: four swipeable cards on the daily hunt, snapping, scoring and friends. Opens by itself once
 * per device after choosing a username (app/_layout.tsx), and from Profile → How to play. Opening it counts
 * as seen, so Skip, Android back and finishing all close it for good. Each card shows the real app component it
 * talks about (features/tutorial/demos.tsx), mounted when the card is first reached so its entrance plays then.
 */
export default function HowToPlayScreen() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const theme = useTheme();
  const scroller = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  // The furthest card reached so far: demos mount on arrival and stay mounted.
  const [reached, setReached] = useState(0);
  const last = page === CARDS.length - 1;

  useEffect(() => {
    markTutorialSeen();
  }, []);

  const params = {
    easy: fmt.formatNumber(MAX_POINTS.easy),
    medium: fmt.formatNumber(MAX_POINTS.medium),
    hard: fmt.formatNumber(MAX_POINTS.hard),
    first: fmt.formatNumber(COMBO_BONUS[0]),
    next: fmt.formatNumber(COMBO_BONUS[1]),
  };

  const show = (p: number) => {
    setPage(p);
    setReached((r) => Math.max(r, p));
  };
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) show(Math.round(e.nativeEvent.contentOffset.x / width));
  };
  const next = () => {
    if (last) return goBack();
    scroller.current?.scrollTo({ x: (page + 1) * width, animated: true });
    show(page + 1);
  };

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={[styles.flex, styles.centerY]}>
        <View style={styles.frame}>
          <View style={styles.barWrap}>
            <View style={[styles.bar, styles.topBar]}>
              {!last && <Button title={t('tutorial.skip')} variant="ghost" size="small" onPress={goBack} />}
            </View>
          </View>

          <ScrollView
            ref={scroller}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onLayout={onLayout}
            onMomentumScrollEnd={onScrollEnd}
            style={styles.flex}>
            {CARDS.map((card, i) => {
              const title = t(`tutorial.cards.${card.id}.title`);
              const body = t(`tutorial.cards.${card.id}.body`, params);
              return (
                <View key={card.id} style={[styles.page, { width }]}>
                  <View style={styles.column}>
                    <View style={styles.demo}>{i <= reached && <card.Demo />}</View>
                    <View accessible accessibilityLabel={`${title}. ${body}`} style={styles.text}>
                      <ThemedText type="title" style={[styles.center, styles.title]} accessibilityRole="header">
                        {title}
                      </ThemedText>
                      <ThemedText themeColor="textSecondary" style={styles.center}>
                        {body}
                      </ThemedText>
                    </View>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.barWrap}>
            <View style={styles.bar}>
              <View
                accessible
                accessibilityLabel={t('tutorial.page', { current: page + 1, total: CARDS.length })}
                style={styles.dots}>
                {CARDS.map((card, i) => (
                  <View
                    key={card.id}
                    style={[
                      styles.dot,
                      i === page
                        ? [styles.dotActive, { backgroundColor: theme.tint }]
                        : { backgroundColor: theme.border },
                    ]}
                  />
                ))}
              </View>
              <Button title={last ? t('tutorial.done') : t('tutorial.next')} height={56} onPress={next} />
            </View>
          </View>
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerY: {
    justifyContent: 'center',
  },
  frame: {
    flex: 1,
    maxHeight: MaxContentHeight,
  },
  barWrap: {
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
  },
  topBar: {
    minHeight: 48,
    paddingTop: Spacing.two,
    paddingBottom: 0,
    alignItems: 'flex-end',
  },
  page: {
    alignItems: 'center',
  },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    gap: Spacing.four,
  },
  demo: {
    flex: 1,
    minHeight: 0,
  },
  text: {
    gap: Spacing.two,
  },
  center: {
    textAlign: 'center',
  },
  title: {
    lineHeight: 38,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: Radius.pill,
  },
  dotActive: {
    width: 24,
  },
});
