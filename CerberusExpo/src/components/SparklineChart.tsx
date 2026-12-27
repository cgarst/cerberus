import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { Colors } from '../theme';
import { T } from '../ui/kit';

const HEIGHT = 62;

/** A filled line chart. A missing sample breaks the line. */
export function SparklineChart({
  values,
  ceiling,
  color,
  reference,
  scale,
}: {
  values: (number | null)[];
  ceiling: number;
  color: string;
  /** Drawn dashed across the chart. */
  reference?: number;
  scale?: string | null;
}) {
  const [width, setWidth] = useState(0);
  const y = (v: number) => 5 + (HEIGHT - 10) * (1 - Math.max(0, Math.min(ceiling, v)) / ceiling);
  const x = (i: number) => (values.length === 1 ? width : (i / (values.length - 1)) * width);

  // Each unbroken run of samples is its own line and area.
  const runs: { x: number; y: number }[][] = [[]];
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) runs.push([]);
    else runs[runs.length - 1].push({ x: x(i), y: y(v) });
  });

  return (
    <View style={styles.well} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Svg width={width} height={HEIGHT}>
          {reference != null && reference < ceiling ? (
            <Line
              x1={0}
              x2={width}
              y1={y(reference)}
              y2={y(reference)}
              stroke="rgba(255, 255, 255, 0.2)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          ) : null}
          {runs.map((run, i) => {
            if (!run.length) return null;
            const line = run.map((p, n) => `${n ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
            return (
              <React.Fragment key={i}>
                {run.length > 1 ? (
                  <Path
                    d={`${line} L${run[run.length - 1].x} ${HEIGHT} L${run[0].x} ${HEIGHT} Z`}
                    fill={color}
                    fillOpacity={0.2}
                  />
                ) : null}
                <Path
                  d={line}
                  stroke={color}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </React.Fragment>
            );
          })}
        </Svg>
      ) : null}
      {scale ? (
        <T s="caption2" color={Colors.textSecondary} style={styles.scale}>
          {scale}
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  well: { height: HEIGHT, borderRadius: 4, overflow: 'hidden', backgroundColor: Colors.bgDeep },
  scale: { position: 'absolute', top: 3, right: 6 },
});
