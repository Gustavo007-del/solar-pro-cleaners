import { useIsFocused } from '@react-navigation/native';
import { router } from 'expo-router';
import { appRoutes } from '@/constants/routes';
import { signals, useCare, useWords, type Overview } from '@/features/maintenance/api';
import { Layers3, Moon, RotateCcw, Settings2, Sun } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { IconButton } from '@/components/buttons/Buttons';
import { SafeAreaWrapper } from '@/components/layout/Containers';
import { useScreenLayout } from '@/hooks/useScreenLayout';
import { useApplication } from '@/providers/ApplicationProvider';
import { sizes, spacing, typography } from '@/theme';
import { EnergyDetails } from './EnergyDetails';
import { display } from './energy';
import { loadHomeViewport, views, type CameraView, type SceneState } from './homeScene';
import { useHomeEnergy } from './useHomeEnergy';

export function MyHomeScreen() {
  const { data } = useCare();
  return (
    <SafeAreaWrapper edges={['top', 'left', 'right']} style={styles.surface}>
      <ScrollView contentContainerStyle={styles.screen}>
        <HomeEnergyViewer care={data} />
      </ScrollView>
    </SafeAreaWrapper>
  );
}

export function HomeEnergyViewer({ embedded = false, care }: { embedded?: boolean; care?: Overview }) {
  const { say, date, state: statusLabel } = useWords();
  const { scene, next, plan } = useMemo(() => signals(care), [care]);
  const Viewport = useMemo(loadHomeViewport, []);
  const { t } = useTranslation();
  const { profile } = useApplication();
  const { screenMargin } = useScreenLayout();
  const { height, width, fontScale } = useWindowDimensions();
  const focused = useIsFocused(),
    reduced = useReducedMotion();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [options, setOptions] = useState(false),
    [labels, setLabels] = useState(true),
    [rotate, setRotate] = useState(false);
  const [camera, setCamera] = useState<{ view: CameraView; command: number }>({
    view: 'Overview',
    command: 0,
  });
  const [nightOverride, setNightOverride] = useState<boolean>();
  // The authenticated profile supplies installation metadata. A telemetry
  // provider can supply a Reading here when an inverter integration exists.
  const energy = useHomeEnergy();
  const night = nightOverride ?? energy.night;
  const flowExample = Viewport && energy.status !== 'live' ? (night ? 'night' : 'day') : null;
  const recent = energy.history.slice(-2);
  const trend = recent.length === 2 && energy.status === 'live'
    ? t(recent[1].kw > recent[0].kw ? 'myHome.rising' : recent[1].kw < recent[0].kw ? 'myHome.falling' : 'myHome.steady')
    : null;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setForeground(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  const state = useMemo<SceneState>(
    () => ({
      version: 1,
      maintenance: scene,
      type: 'state',
      active: foreground && focused,
      reduced,
      rotate,
      labels,
      ...camera,
      ev: energy.ev,
      night,
      flow: energy.flow,
      flowExample,
      text: {
        Solar: [t('myHome.Solar'), display(energy.solar, 'kW'), [
          energy.production === null ? null : t('myHome.production') + ' ' + display(energy.production, 'kWh'), trend,
        ].filter(Boolean).join('\n')],
        Home: [t('myHome.Home'), display(energy.home, 'kW'),
          energy.usage === null ? '' : t('myHome.usage') + ' ' + display(energy.usage, 'kWh')],
        Battery: [t('myHome.Battery'), display(energy.percent, '%'), [
          energy.charge === null ? null : t(energy.charge > 0 ? 'myHome.charging' : energy.charge < 0 ? 'myHome.discharging' : 'myHome.idle') + ' ' + display(Math.abs(energy.charge), 'kW'),
          energy.remaining === null ? null : t('myHome.remaining') + ' ' + display(energy.remaining, 'kWh'),
        ].filter(Boolean).join('\n')],
        Grid: [t('myHome.Grid'), display(energy.grid === null ? null : Math.abs(energy.grid), 'kW'), [
          energy.imported === null ? null : t('myHome.import') + ' ' + display(energy.imported, 'kW'),
          energy.exported === null ? null : t('myHome.export') + ' ' + display(energy.exported, 'kW'),
        ].filter(Boolean).join('\n')],
        Inverter: [t('myHome.Inverter'), display(energy.distribution, 'kW')],
      },
    }),
    [camera, energy, focused, foreground, labels, night, reduced, rotate, t, trend, flowExample, scene],
  );
  function focus(view: CameraView) {
    setCamera((prev) => ({ view, command: prev.command + 1 }));
  }
  const status = flowExample ? 'flowExample' : energy.status;
  const installation = [
    profile?.solarCompany,
    profile?.solarCapacityKv ? profile.solarCapacityKv + ' kV' : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  const summary = [
    [t('myHome.Solar'), display(energy.solar, 'kW')],
    [t('myHome.Home'), display(energy.home, 'kW')],
    [t('myHome.Battery'), display(energy.percent, '%')],
    [
      t(energy.grid && energy.grid < 0 ? 'myHome.export' : 'myHome.Grid'),
      display(energy.grid === null ? null : Math.abs(energy.grid), 'kW'),
    ],
  ];
  const descriptions = {
    Overview: t('myHome.gesture'),
    Solar: [
      display(energy.solar, 'kW'),
      t('myHome.production'),
      display(energy.production, 'kWh'),
      trend,
    ]
      .filter(Boolean)
      .join('  ·  '),
    Interior: [display(energy.home, 'kW'), t('myHome.usage'), display(energy.usage, 'kWh')].join(
      '  ·  ',
    ),
    Battery: [
      display(energy.percent, '%'),
      energy.charge === null
        ? t('myHome.Battery')
        : t(
            energy.charge > 0
              ? 'myHome.charging'
              : energy.charge < 0
                ? 'myHome.discharging'
                : 'myHome.idle',
          ),
      display(energy.charge === null ? null : Math.abs(energy.charge), 'kW'),
      ...(energy.remaining === null ? [] : [display(energy.remaining, 'kWh')]),
    ].join('  ·  '),
    Grid: [
      t('myHome.import'),
      display(energy.imported, 'kW'),
      t('myHome.export'),
      display(energy.exported, 'kW'),
    ].join('  ·  '),
    Inverter: t('myHome.inverterDetail'),
  };
  return (
    <View style={[styles.surface, embedded && styles.embedded]}>
      <View style={[styles.header, { paddingHorizontal: screenMargin }]}>
        <Text accessibilityRole="header" style={styles.title}>{t('myHome.title')}</Text>
        {Viewport && <View style={styles.lightControl}>
          {night ? <Moon size={16} color="#cdb9ff" /> : <Sun size={16} color="#ffd36a" />}
          <Text style={styles.statusText}>{t(night ? 'myHome.night' : 'myHome.day')}</Text>
          <Switch accessibilityLabel={t('myHome.nightMode')} value={night} onValueChange={setNightOverride}
            trackColor={{ false: '#526778', true: '#7866aa' }} thumbColor={night ? '#ece3ff' : '#ffe19b'} />
        </View>}
        {Viewport && <IconButton icon={Settings2} accessibilityLabel={t('myHome.options')}
          style={styles.iconButton} onPress={() => setOptions((v) => !v)} />}
      </View>
      <View style={{ paddingBottom: embedded ? spacing.sm : spacing.xl }}>
        {options && (
          <View style={[styles.options, { paddingHorizontal: screenMargin }]}>
            <Toggle label={t('myHome.labels')} value={labels} change={setLabels} />
            {!reduced && <Toggle label={t('myHome.orbit')} value={rotate} change={setRotate} />}
          </View>
        )}
        <View style={styles.instrument}>
          <View style={[styles.instrumentHeader, { paddingHorizontal: screenMargin }]}>
            <View style={styles.homeName}>
              <Layers3 size={17} color="#95dce5" />
              <Text style={styles.install}>{installation || t('myHome.system')}</Text>
            </View>
            <View style={styles.status}>
              <View
                style={[styles.dot, { backgroundColor: status === 'live' ? '#71edce' : '#bed0d6' }]}
              />
              <Text style={styles.statusText}>{t(`myHome.${status}`)}</Text>
            </View>
          </View>
          {(!embedded || energy.status === 'live') && <View style={[styles.summary, { paddingHorizontal: screenMargin }]}>
            {summary.map(([name, value]) => (
              <View
                key={name}
                style={[styles.metric, { minWidth: width < 350 || fontScale > 1.25 ? '40%' : '18%' }]}
              >
                <Text style={styles.metricName}>{name}</Text>
                <Text style={styles.metricValue}>{value}</Text>
              </View>
            ))}
          </View>}
          {Viewport ? <Viewport state={state} focused={focused} revealOnLaunch={embedded} onReplay={() => focus('Overview')}
            height={Math.min(embedded ? 480 : 630, Math.max(embedded ? 275 : 300, height * (embedded ? 0.44 : 0.53)))} /> :
            <Text style={[styles.updateMessage, { paddingHorizontal: screenMargin }]}>{t('myHome.updateRequired')}</Text>}
          {Viewport && <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.views}
          >
            {views.map((v) => (
              <Pressable
                key={v}
                accessibilityRole="button"
                accessibilityState={{ selected: v === camera.view }}
                onPress={() => focus(v)}
                style={[styles.tab, v === camera.view && styles.selected]}
              >
                <Text style={[styles.tabText, v === camera.view && styles.selectedText]}>
                  {t(`myHome.${v}`)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>}
        </View>
        <View style={{ paddingHorizontal: screenMargin }}>
          {Viewport && <View style={styles.caption}>
            <Text style={[styles.body, { flex: 1 }]}>{flowExample ?
              t(flowExample === 'day' ? 'myHome.dayFlow' : 'myHome.nightFlow') : descriptions[camera.view]}</Text>
            <IconButton
              icon={RotateCcw}
              style={styles.iconButton}
              accessibilityLabel={t('myHome.reset')}
              onPress={() => focus('Overview')}
            />
          </View>}
          {care && (care.last_cleaned || care.last_inspection || plan || scene.inverter) && <>
            <Text style={styles.body}>{say('Last cleaned', 'അവസാന ക്ലീനിങ്')} {date(care.last_cleaned)} · {say('Inspection', 'പരിശോധന')} {date(care.last_inspection)}</Text>
            {scene.inverter && <Text style={[styles.body, { color: '#ffd499' }]}>{say('Inverter issue reported', 'ഇൻവെർട്ടർ പ്രശ്നം റിപ്പോർട്ട് ചെയ്തു')}</Text>}
            {plan && <Pressable accessibilityRole="button" onPress={() => router.navigate(appRoutes.myPlan)} style={styles.caption}>
              <Text style={[styles.body, { color: scene.due ? '#ffd499' : '#71edce' }]}>AMC · {statusLabel(plan.status)} {next ? ' · ' + say('Next', 'അടുത്തത്') + ' ' + date(next.due) : ''} ›</Text>
            </Pressable>}
          </>}
          {embedded ? <Pressable accessibilityRole="button" style={styles.caption} onPress={() => router.navigate(appRoutes.myHome)}>
            <Text style={styles.statusText}>{say('View energy details', 'ഊർജ വിവരങ്ങൾ കാണുക')} ›</Text>
          </Pressable> : <EnergyDetails energy={energy} />}
        </View>
      </View>
    </View>
  );
}
function Toggle({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <View style={styles.caption}>
      <Text style={[styles.body, { flex: 1 }]}>{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={change} />
    </View>
  );
}
const styles = StyleSheet.create({
  surface: { backgroundColor: '#0b1a24' },
  screen: { alignSelf: 'center', width: '100%', maxWidth: sizes.screenMaxWidth },
  embedded: { borderRadius: 24, overflow: 'hidden' },
  header: { minHeight: sizes.header, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs,
    paddingVertical: spacing.xs, borderBottomWidth: 1, borderColor: '#324955' },
  title: { ...typography.heading, flexGrow: 1, flexShrink: 1, color: '#f2f8fb' },
  lightControl: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: sizes.touchTarget },
  iconButton: { backgroundColor: '#b9e8e8', borderColor: '#b9e8e8' },
  instrument: { backgroundColor: '#0b1a24' },
  instrumentHeader: {
    paddingTop: 19,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 9,
  },
  homeName: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  install: { ...typography.label, color: '#e5f3f6', flexShrink: 1 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderColor: '#3c5560',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { ...typography.metadata, color: '#c3d7df' },
  updateMessage: { ...typography.body, color: '#e5f3f6', paddingVertical: 20 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 17 },
  metric: { flexGrow: 1 },
  metricName: { ...typography.metadata, color: '#aabfc8' },
  metricValue: { fontSize: 18, fontWeight: '600', color: '#edf8fb', fontVariant: ['tabular-nums'] },
  views: { paddingHorizontal: 12, paddingBottom: 9, alignItems: 'center', gap: 4 },
  tab: { paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 12 },
  selected: { backgroundColor: '#223f4c' },
  tabText: { ...typography.label, color: '#b3c7d0' },
  selectedText: { color: '#b3f8ff' },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  body: { ...typography.supporting, color: '#c6d9df' },
  options: { paddingVertical: 6 },
});
