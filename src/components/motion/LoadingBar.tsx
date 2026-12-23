import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';

const trackWidth = 156;
const beamWidth = 64;

export function LoadingBar({ label, active = true }: { label: string; active?: boolean }) {
  const reduced = useReducedMotion();
  const position = useSharedValue((trackWidth - beamWidth) / 2);
  const beam = useAnimatedStyle(() => ({ transform: [{ translateX: position.value }] }));

  useEffect(() => {
    if (reduced || !active) return;
    position.value = -beamWidth;
    position.value = withRepeat(withTiming(trackWidth, {
      duration: 1150, easing: Easing.linear, reduceMotion: ReduceMotion.System,
    }), -1);
    return () => {
      cancelAnimation(position);
      position.value = (trackWidth - beamWidth) / 2;
    };
  }, [active, position, reduced]);

  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.track}>
      <Animated.View style={[styles.beam, beam]}>
        <LinearGradient colors={['#245266', '#7df7f0', '#245266']}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: trackWidth, maxWidth: '100%', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: '#245266' },
  beam: { width: beamWidth, height: '100%' },
});
