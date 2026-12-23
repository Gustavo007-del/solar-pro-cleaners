import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import WebView from 'react-native-webview';
import { useTranslation } from 'react-i18next';

import { hasOpenedConstruction, saveConstructionStatus } from '@/services/storage/setupStorage';
import { LoadingBar } from '@/components/motion/LoadingBar';
import type { SceneState } from './homeScene';

let openedThisSession = false;
let homeIntroStarted = false;
function record(status: 'started' | 'complete' | 'skipped') {
  openedThisSession = true;
  // A storage failure should still leave the house usable for this session.
  void saveConstructionStatus(status).catch(() => {});
}
async function assetFile(id: number) {
  const asset = await Asset.fromModule(id).downloadAsync();
  if (!asset.localUri) throw Error('Asset unavailable');
  return new File(asset.localUri);
}
async function loadScene() {
  const [template, model] = await Promise.all([
    assetFile(require('../../../assets/my-home/viewer.homeview')).then((file) => file.text()),
    assetFile(require('../../../assets/my-home/courtyard.glb')).then((file) => file.base64()),
  ]);
  return { html: template.replace('__COURTYARD_GLB__', model), baseUrl: 'about:blank' };
}

export function SmartHomeViewport({ state, height, focused, revealOnLaunch = false, onReplay }: {
  state: SceneState; height: number; focused: boolean; revealOnLaunch?: boolean; onReplay: () => void;
}) {
  const { t } = useTranslation();
  const web = useRef<WebView>(null);
  const [attempt, retry] = useState(0);
  const [source, setSource] = useState<Awaited<ReturnType<typeof loadScene>>>();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const eligible = useRef(false);
  const serial = useRef(0);
  const currentRun = useRef(0);
  const documentId = useRef('');
  const [instance, setInstance] = useState('');
  const [run, setRun] = useState(0);
  function play() {
    currentRun.current = ++serial.current;
    record('started');
    setRun(currentRun.current);
  }
  function finish(status: 'complete' | 'skipped') {
    if (!currentRun.current) return;
    currentRun.current = 0;
    record(status);
    setRun(0);
  }
  function fail() {
    finish('skipped');
    setPhase('error');
  }
  useEffect(() => () => {
    if (currentRun.current) record('skipped');
  }, []);
  useEffect(() => {
    let mounted = true;
    setSource(undefined);
    setPhase('loading');
    documentId.current = '';
    setInstance('');
    Promise.all([loadScene(), revealOnLaunch ? false : hasOpenedConstruction().catch(() => true)])
      .then(([result, seen]) => {
        if (mounted) {
          eligible.current = !seen;
          setSource(result);
        }
      })
      .catch(() => {
        if (mounted) setPhase('error');
      });
    return () => {
      mounted = false;
    };
  }, [attempt, revealOnLaunch]);
  useEffect(() => {
    if (phase !== 'loading' || !state.active) return;
    const timer = setTimeout(fail, 30000);
    return () => clearTimeout(timer);
  }, [attempt, phase, state.active]);
  useEffect(() => {
    if (!instance || phase === 'error') return;
    if (eligible.current && !(revealOnLaunch ? homeIntroStarted : openedThisSession)) {
      if (!state.active) return;
      eligible.current = false;
      if (revealOnLaunch) homeIntroStarted = true;
      if (!state.reduced) {
        play();
        return;
      }
      record('skipped');
    }
    if (run && (!focused || state.reduced)) {
      finish('skipped');
      return;
    }
    web.current?.postMessage(JSON.stringify({ ...state, instance, run }));
  }, [state, phase, focused, instance, run, revealOnLaunch]);
  return (
    <View>
      <View style={[styles.frame, { height }]}>
        {source && phase !== 'error' && (
          <WebView
            ref={web}
            key={attempt}
            source={source}
            style={styles.web}
            containerStyle={styles.web}
            scrollEnabled={false}
            nestedScrollEnabled
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={(req) => req.url === 'about:blank'}
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            onError={fail}
            onRenderProcessGone={fail}
            onContentProcessDidTerminate={fail}
            onMessage={({ nativeEvent }) => {
              try {
                const message = JSON.parse(nativeEvent.data);
                if (message.version !== 1 || typeof message.instance !== 'string') return;
                if (message.type === 'ready' && message.instance !== documentId.current) {
                  // A recreated WebView receives the completed house immediately.
                  finish('skipped');
                  documentId.current = message.instance;
                  setPhase('loading');
                  setInstance(message.instance);
                } else if (message.type === 'error') {
                  fail();
                } else if (message.instance === documentId.current) {
                  if (message.type === 'displayed') setPhase('ready');
                  if (message.run === currentRun.current) {
                    if (message.type === 'constructionFinished') finish('complete');
                    if (message.type === 'constructionSkipped') finish('skipped');
                  }
                }
              } catch {
                /* Ignore unsupported bridge messages. */
              }
            }}
          />
        )}
        {phase !== 'ready' && (
          <View style={styles.overlay}>
            {phase === 'loading' && <LoadingBar label={t('myHome.loading')} active={state.active} />}
            <Text accessibilityLiveRegion="polite" style={styles.title}>
              {t(phase === 'error' ? 'myHome.sceneError' : 'myHome.loading')}
            </Text>
            {phase === 'error' && (
              <Pressable
                accessibilityRole="button"
                style={styles.retry}
                onPress={() => retry((n) => n + 1)}
              >
                <Text style={styles.title}>{t('common.retry')}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
      {phase === 'ready' && !state.reduced && (
        <Pressable accessibilityRole="button" style={styles.constructionButton}
          onPress={() => {
            if (currentRun.current) finish('skipped');
            else { onReplay(); play(); }
          }}>
          <Text style={styles.constructionText}>{t(run ? 'myHome.skipConstruction' : 'myHome.replayConstruction')}</Text>
        </Pressable>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  frame: { width: '100%', backgroundColor: '#0b1a24', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#0b1a24' },
  constructionButton: { alignSelf: 'flex-end', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  constructionText: { color: '#abe7ed', fontSize: 14, fontWeight: '600' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    gap: 12,
    backgroundColor: '#0b1a24',
  },
  title: { color: '#ddf4f6', fontSize: 15, textAlign: 'center' },
  retry: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#56818b',
    borderRadius: 8,
  },
});
