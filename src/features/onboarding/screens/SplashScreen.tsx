import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { Image, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient as StrokeGradient, Path, Stop } from 'react-native-svg';
import { useTranslation } from 'react-i18next';

import { BrandMark } from '@/components/brand/BrandMark';
import { PrimaryButton } from '@/components/buttons/Buttons';
import { SafeAreaWrapper } from '@/components/layout/Containers';
import { useApplication } from '@/providers/ApplicationProvider';
import { useApiMessage } from '@/hooks/useApiMessage';
import { colors, sizes, spacing, typography } from '@/theme';

function LoadingMark({ loading, size }: { loading: boolean; size: number }) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  const orbit = useAnimatedStyle(() => ({ transform: [{ rotate: turn.value + 'deg' }] }));

  useEffect(() => {
    if (!loading || reduced) return;
    turn.value = 0;
    turn.value = withRepeat(withTiming(360, { duration: 2200, easing: Easing.linear }), -1);
    return () => cancelAnimation(turn);
  }, [loading, reduced, turn]);

  return (
    <View style={{ width: size, height: size }} accessible={loading}
      accessibilityRole={loading ? 'progressbar' : undefined}
      accessibilityLabel={loading ? t('common.loading') : undefined}>
      <BrandMark size={size} />
      {loading && (
        <Animated.View style={[StyleSheet.absoluteFill, orbit]} pointerEvents="none">
          <Svg width={size} height={size} viewBox="0 0 160 160">
            <Defs>
              <StrokeGradient id="orbit" x1="0%" y1="100%" x2="100%" y2="0%">
                <Stop offset="0" stopColor="#00BBD7" stopOpacity="0" />
                <Stop offset="0.54" stopColor="#00BBD7" />
                <Stop offset="1" stopColor="#1FA76B" />
              </StrokeGradient>
            </Defs>
            <Circle cx={80} cy={80} r={67} stroke="#C9E8DE" strokeWidth={1.5} fill="none" />
            <Path d="M 13 80 A 67 67 0 0 1 127.38 32.62" stroke="url(#orbit)"
              strokeWidth={2.5} fill="none" strokeLinecap="round" />
            <Circle cx={127.38} cy={32.62} r={9} fill="#20BA88" opacity={0.16} />
            <Circle cx={127.38} cy={32.62} r={4} fill="#139F71" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

export function SplashScreen() {
  const { phase, initializationError, retryInitialization, locale } = useApplication();
  const { t } = useTranslation();
  const message = useApiMessage();
  const { width, height } = useWindowDimensions();
  const unavailable = phase === 'unavailable';
  const markSize = Math.min(160, width * 0.45, height * 0.23);
  const sceneHeight = Math.min(width * 1.2, height * 0.62);

  return (
    <SafeAreaWrapper edges={['top']} style={styles.sky}>
      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <View pointerEvents="none" style={[styles.scene, { height: sceneHeight }]}>
          <Image source={require('../../../../assets/branding/solar-dawn.jpg')}
            accessible={false} resizeMode="cover" style={styles.photo} />
          <LinearGradient colors={[colors.splashSky, '#F4FCF900']} style={styles.fade} />
        </View>
        <View style={[styles.identity, { marginBottom: sceneHeight * 0.53 }]}>
          <LoadingMark loading={!unavailable} size={markSize} />
          <Text accessibilityRole="header" style={[styles.title, locale === 'ml' && styles.malayalamTitle]}>
            {t('brand.name')}
          </Text>
          {unavailable ? (
            <>
              <Text accessibilityLiveRegion="polite" style={styles.description}>
                {message(initializationError, t('error.startup'))}
              </Text>
              <PrimaryButton label={t('common.retry')} onPress={retryInitialization} style={styles.retry} />
            </>
          ) : (
            <Text style={styles.description}>{t('brand.tagline')}</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaWrapper>
  );
}

const styles = StyleSheet.create({
  sky: { backgroundColor: colors.splashSky },
  content: { flexGrow: 1, alignItems: 'center' },
  scene: { position: 'absolute', bottom: 0, width: '100%' },
  photo: { position: 'absolute', width: '100%', height: '100%' },
  fade: { height: '40%' },
  identity: {
    flexGrow: 1, width: '100%', maxWidth: sizes.screenMaxWidth, alignItems: 'center',
    justifyContent: 'center', paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl,
  },
  title: {
    color: '#093F39', fontWeight: '700', fontSize: 40, lineHeight: 54,
    textAlign: 'center', marginTop: spacing.sm,
  },
  malayalamTitle: { fontSize: 30, lineHeight: 46 },
  description: { ...typography.body, color: '#41635C', textAlign: 'center', marginTop: spacing.xs },
  retry: { alignSelf: 'center', marginTop: spacing.lg },
});
