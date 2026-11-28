import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { textStyles, ThemedText, type ThemedTextProps } from '@/components/themed-text';

type FitTextProps = Omit<ThemedTextProps, 'numberOfLines' | 'adjustsFontSizeToFit'> & {
  /** Smallest size, as a share of the type's size, the text may shrink to. */
  minScale?: number;
  /**
   * Style for the box the text has to fit in. Its width must come from the parent, not the text: it
   * stretches across a column by default, and in a row give it `flex: 1` (a box sized by its own text
   * would shrink along with the text).
   */
  containerStyle?: StyleProp<ViewStyle>;
  align?: 'left' | 'center' | 'right';
  /** Told the scale the text settled on (1 = full size), so a parent can switch to a roomier layout. */
  onScale?: (scale: number) => void;
};

/**
 * One line of text that shrinks to fit its box instead of being clipped, so long translations
 * ("Aujourd'hui", "Classement") still fit a fixed-width tab. React Native's adjustsFontSizeToFit
 * doesn't shrink on Android, so this measures the text's natural width off-screen and scales the
 * font size itself, the same way on both platforms.
 */
export function FitText({
  style,
  type = 'default',
  minScale = 0.6,
  containerStyle,
  align = 'center',
  maxFontSizeMultiplier,
  allowFontScaling,
  onScale,
  children,
  ...rest
}: FitTextProps) {
  // null until laid out: a box squeezed to zero width is a real (and the worst) result, not "unknown".
  const [boxWidth, setBox] = useState<number | null>(null);
  const laidOut = boxWidth !== null;
  const box = boxWidth ?? 0;
  const [natural, setNatural] = useState(0);
  // Extra shrink found by checking the drawn line: glyph widths (heavy weights especially) don't shrink
  // exactly in proportion to the font size, so a line predicted to fit can still come out ellipsized.
  // Tied to the text and box it was found for, and only ever lowered, so it can't flip back and forth.
  const text = typeof children === 'string' ? children : null;
  const fitKey = `${text}|${Math.round(box)}`;
  const [correction, setCorrection] = useState({ key: '', value: 1 });
  const extra = correction.key === fitKey ? correction.value : 1;

  const fontSize = StyleSheet.flatten([textStyles[type], style])?.fontSize ?? 16;
  // A little slack: Android ellipsizes a line that measures exactly the box's width.
  const room = box - 4;
  const predicted = laidOut && natural > room ? Math.max(0, room / natural) * 0.95 : 1;
  const scale = laidOut ? Math.max(minScale, Math.min(1, predicted * extra)) : 1;
  const measured = laidOut && natural > 0;

  // The drawn line still cut off (Android reports the ellipsized text): step down 5% and try again.
  const checkFit = (lines: { text: string }[]) => {
    if (!measured || text === null || scale <= minScale) return;
    const drawn = (lines[0]?.text ?? '').trimEnd();
    if (lines.length > 1 || drawn !== text.trimEnd()) {
      setCorrection({ key: fitKey, value: extra * 0.95 });
    }
  };

  useEffect(() => {
    if (measured) onScale?.(scale);
  }, [measured, scale, onScale]);

  return (
    <View style={[styles.box, containerStyle]}>
      <View onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
        <ThemedText
          type={type}
          numberOfLines={1}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          allowFontScaling={allowFontScaling}
          style={[{ textAlign: align }, style, scale < 1 && { fontSize: fontSize * scale }]}
          onTextLayout={(e) => checkFit(e.nativeEvent.lines)}
          {...rest}>
          {children}
        </ThemedText>
        {/* Measures the unshrunk text on an unbounded line. */}
        <View
          style={styles.measure}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden>
          <ThemedText
            // Remount per text: Android doesn't always report a new layout when only the text changes
            // (e.g. after switching language), which would leave a stale width.
            key={typeof children === 'string' ? children : undefined}
            type={type}
            numberOfLines={1}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            allowFontScaling={allowFontScaling}
            style={style}
            onTextLayout={(e) => setNatural(e.nativeEvent.lines[0]?.width ?? 0)}>
            {children}
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', minWidth: 0 },
  // A row scaled to its minimum and still too wide is cut at the box's edge rather than spilling out of its card.
  clip: { overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  measure: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 4000,
    opacity: 0,
    alignItems: 'flex-start',
  },
});

/**
 * A row (e.g. a level pill and the points beside it) that shrinks as a whole to fit its box, for rows that
 * must stay one line inside a fixed-height card. It lays the row out at its natural width and scales it
 * down from the left edge, so every part keeps its proportions instead of one part being cut off.
 * Like FitText, the box takes its width from the parent: it stretches across a column, or pass
 * `containerStyle={{ flex: 1 }}` in a row.
 */
export function FitRow({
  children,
  style,
  containerStyle,
  minScale = 0.6,
}: {
  children: ReactNode;
  /** Style for the row itself (gap, alignment). */
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  minScale?: number;
}) {
  const { i18n } = useTranslation();
  const [box, setBox] = useState(0);
  const [natural, setNatural] = useState(0);
  const scale = box > 0 && natural > box ? Math.max(minScale, box / natural) : 1;

  return (
    <View style={[styles.box, styles.clip, containerStyle]} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      <View
        style={[
          styles.row,
          style,
          // Its natural width, so no text inside gets cut off before the scale is applied.
          natural > 0 && { width: Math.ceil(natural) + 1 },
          scale < 1 && { transform: [{ scale }], transformOrigin: 'left center' },
        ]}>
        {children}
      </View>
      <View
        style={styles.measure}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden>
        {/* Keyed by language so Android lays it out afresh after a switch. */}
        <View key={i18n.language} style={[styles.row, style]} onLayout={(e) => setNatural(e.nativeEvent.layout.width)}>
          {children}
        </View>
      </View>
    </View>
  );
}
