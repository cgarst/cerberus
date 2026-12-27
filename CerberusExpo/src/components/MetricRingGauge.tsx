import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Colors } from '../theme';
import { T } from '../ui/kit';

const SIZE = 58;
const STROKE = 6;
// The stroke is centred on the circle's edge, as SwiftUI draws it.
const RADIUS = SIZE / 2;
const AROUND = 2 * Math.PI * RADIUS;
const BOX = SIZE + STROKE;

export function MetricRingGauge({
  title,
  name,
  percent,
  detail,
}: {
  title: string;
  name?: string | null;
  percent?: number | null;
  detail: string;
}) {
  const value = Math.max(0, Math.min(100, percent ?? 0));
  const tone = value >= 90 ? Colors.red : value >= 70 ? Colors.orange : Colors.steamBlue;
  return (
    <View style={styles.gauge}>
      <View style={styles.ring}>
        <Svg width={BOX} height={BOX} style={styles.svg}>
          <Circle cx={BOX / 2} cy={BOX / 2} r={RADIUS} stroke="rgba(255, 255, 255, 0.12)" strokeWidth={STROKE} fill="none" />
          {value > 0 ? (
            <Circle
              cx={BOX / 2}
              cy={BOX / 2}
              r={RADIUS}
              stroke={tone}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${(AROUND * value) / 100} ${AROUND}`}
              fill="none"
              transform={`rotate(-90 ${BOX / 2} ${BOX / 2})`}
            />
          ) : null}
        </Svg>
        <T s="footnote" bold>
          {percent == null ? '–' : `${Math.round(percent)}%`}
        </T>
      </View>
      <T s="caption" bold>
        {title}
      </T>
      <T s="caption2" color={Colors.textSecondary} numberOfLines={1}>
        {name ?? ''}
      </T>
      <T s="caption2" color={Colors.textSecondary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {detail}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  gauge: { flex: 1, alignItems: 'center', gap: 4 },
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  svg: { position: 'absolute', top: -STROKE / 2, left: -STROKE / 2 },
});
