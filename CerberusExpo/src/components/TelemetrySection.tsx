import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SystemMetrics } from '../api/models';
import { Colors } from '../theme';
import { Card, Header, Row, T } from '../ui/kit';
import { MetricRingGauge } from './MetricRingGauge';
import { SparklineChart } from './SparklineChart';

const whole = (v?: number | null) => (v == null ? null : `${Math.round(v)}°C`);
const memory = (used?: number | null, total?: number | null) =>
  used == null || total == null ? null : `${used.toFixed(1)}/${Math.round(total)}G`;
const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');
const average = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <Row style={styles.reading}>
      <T s="caption" bold color={Colors.textSecondary}>
        {label}
      </T>
      <T s="headline">{value}</T>
    </Row>
  );
}

export function TelemetrySection({ metrics }: { metrics: SystemMetrics }) {
  const fps = (metrics.fpsHistory ?? []).filter((v): v is number => v != null);
  const times = (metrics.frametimeHistoryMs ?? []).filter((v): v is number => v != null);
  const maxFps = Math.max(0, ...fps);
  const peak = Math.max(0, ...times);
  const frametime = metrics.frametimeMs;
  const frameColor = peak > 33.3 ? Colors.red : peak > 16.7 ? Colors.orange : Colors.steamGreenBright;
  const fpsCeiling = Math.max(60, Math.ceil((maxFps * 1.1) / 30) * 30);
  const timeCeiling = Math.max(20, Math.ceil((peak * 1.15) / 5) * 5);

  return (
    <View style={styles.section}>
      <Header text="SYSTEM STATS" />
      <Card>
        <Row style={styles.gauges}>
          <MetricRingGauge title="CPU" name={metrics.cpuName} percent={metrics.cpuPercent} detail={join(whole(metrics.cpuTempC))} />
          <MetricRingGauge
            title="GPU"
            name={metrics.gpuName}
            percent={metrics.gpuPercent}
            detail={join(whole(metrics.gpuTempC), memory(metrics.gpuVramUsedGb, metrics.gpuVramTotalGb))}
          />
          <MetricRingGauge
            title="RAM"
            name={metrics.ramName}
            percent={metrics.ramPercent}
            detail={join(memory(metrics.ramUsedGb, metrics.ramTotalGb))}
          />
        </Row>
      </Card>
      {metrics.fps != null || frametime != null ? (
        <>
          <Header text="GAME STATS" />
          <Card>
            <Reading label="FRAMERATE" value={metrics.fps == null ? '–' : `${Math.round(metrics.fps)} fps`} />
            <T s="caption2" color={Colors.textSecondary}>
              {fps.length ? `${Math.round(Math.min(...fps))} min · ${Math.round(average(fps))} avg` : ''}
            </T>
            <SparklineChart
              values={metrics.fpsHistory ?? []}
              color={Colors.steamBlue}
              ceiling={fpsCeiling}
              scale={fps.length ? `${fpsCeiling}` : null}
            />
            <Reading label="FRAMETIME" value={frametime == null ? '–' : `${frametime.toFixed(1)} ms`} />
            <T s="caption2" color={Colors.textSecondary}>
              {times.length ? `${average(times).toFixed(1)} avg · ${peak.toFixed(1)} peak ms` : ''}
            </T>
            <SparklineChart
              values={metrics.frametimeHistoryMs ?? []}
              color={frameColor}
              reference={16.7}
              ceiling={timeCeiling}
              scale={times.length ? `${timeCeiling} ms` : null}
            />
          </Card>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  gauges: { alignItems: 'flex-start' },
  reading: { justifyContent: 'space-between' },
});
