import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Line, Polyline } from 'react-native-svg';
import { spacing, typography } from '@/theme';
import { display, type Energy } from './energy';

const legend = [
  ['Solar', '#47efff'],
  ['Home', '#92d8fb'],
  ['Battery', '#bba4ff'],
  ['import', '#ffcd8a'],
  ['export', '#65eab8'],
] as const;

export function EnergyDetails({ energy }: { energy: Energy }) {
  const { t } = useTranslation();
  const points = energy.history;
  const first = points[0]?.time,
    last = points[points.length - 1]?.time;
  const peak = Math.max(0, ...points.map((point) => point.kw));
  const rows = [
    ['production', energy.production],
    ['usage', energy.usage],
    ['charged', energy.charged],
    ['import', energy.purchased],
    ['export', energy.sold],
    ['independence', energy.independence],
  ] as const;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{t('myHome.today')}</Text>
      {rows.some(([, value]) => value !== null) ? (
        rows
          .filter(([, value]) => value !== null)
          .map(([key, value]) => (
            <View key={key} style={styles.row}>
              <Text style={styles.body}>{t(`myHome.${key}`)}</Text>
              <Text style={styles.value}>{display(value, key === 'independence' ? '%' : 'kWh')}</Text>
            </View>
          ))
      ) : (
        <Text style={styles.body}>{t(energy.status === 'live' ? 'myHome.noTotals' : 'myHome.noMeter')}</Text>
      )}
      {points.length > 1 && last > first && (
        <View accessible accessibilityLabel={t('myHome.chart', { peak: display(peak, 'kW') })}>
          <Text style={styles.body}>{t('myHome.chart', { peak: display(peak, 'kW') })}</Text>
          <Svg height={66} width="100%" viewBox="0 0 300 64" preserveAspectRatio="none">
            <Line x1="0" x2="300" y1="60" y2="60" stroke="#69828c" />
            <Polyline
              fill="none"
              stroke="#47efff"
              strokeWidth="2"
              points={points
                .map(
                  (p) => `${3 + (294 * (p.time - first)) / (last - first)},${60 - (55 * p.kw) / (peak || 1)}`,
                )
                .join(' ')}
            />
          </Svg>
          <View style={styles.row}>
            <Text style={styles.body}>
              {new Date(first).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
            <Text style={styles.body}>
              {new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
        </View>
      )}
      <Text style={styles.heading}>{t('myHome.legend')}</Text>
      <View style={styles.legend}>
        {legend.map(([key, color]) => (
          <View key={key} style={styles.item}>
            <View style={[styles.line, { backgroundColor: color }]} />
            <Text style={styles.body}>{t(`myHome.${key}`)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: spacing.xs, paddingBottom: spacing.xl },
  heading: { ...typography.section, color: '#f2f8fb', marginTop: spacing.md },
  body: { ...typography.supporting, color: '#c6d9df' },
  value: { ...typography.label, color: '#edf8fb' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  line: { width: 13, height: 3, borderRadius: 2 },
});
