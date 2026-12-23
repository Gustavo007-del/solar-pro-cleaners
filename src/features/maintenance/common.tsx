import { router } from 'expo-router';
import { Linking, StyleSheet, Text } from 'react-native';
import { useState } from 'react';
import { File, Paths } from 'expo-file-system';
import { OutlineButton } from '@/components/buttons/Buttons';
import { useApiMessage } from '@/hooks/useApiMessage';
import { useSaveAction } from '@/hooks/useSaveAction';
import { appRoutes } from '@/constants/routes';
import { colors, spacing, typography } from '@/theme';
import { photoLink, send, useWords } from './api';

export const styles = StyleSheet.create({
  page: { gap: spacing.lg, paddingVertical: spacing.lg },
  stack: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  title: { ...typography.section, color: colors.deep },
  hero: { ...typography.heading, color: colors.deep },
  text: { ...typography.supporting, color: colors.ink },
  accent: { ...typography.label, color: colors.primary },
  error: { ...typography.supporting, color: colors.error },
  mint: { backgroundColor: colors.mint, gap: spacing.sm },
  divider: { borderTopWidth: 1, borderColor: colors.outline, paddingTop: spacing.md, gap: spacing.sm },
});

export function Failure({ error }: { error: unknown }) {
  const message = useApiMessage();
  const { say } = useWords();
  return <Text accessibilityRole="alert" style={styles.error}>{message(error,
    say('Please check the details and try again.', 'വിവരങ്ങൾ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക.'))}</Text>;
}

export function openJob(id: string) {
  router.push({ pathname: appRoutes.bookingDetails, params: { bookingId: id } });
}

export function Download({ name, contents, label }: { name: string; contents: string; label: string }) {
  const action = useSaveAction();
  return <>
    <OutlineButton label={label} loading={action.pending} onPress={() => void action.save(async () => {
      const sharing = await import('expo-sharing');
      const file = new File(Paths.cache, name + '.txt');
      file.create({ overwrite: true });
      file.write(contents);
      await sharing.shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: label, UTI: 'public.plain-text' });
    })} />
    {action.failed && <Failure error={action.error} />}
  </>;
}

export async function uploadPhoto(id: string, data: string) {
  await send('jobs/' + id + '/photo', { kind: 'issue', data });
}

export function PhotoPicker({ choose }: { choose: (data: string) => Promise<void> }) {
  const { say } = useWords();
  const [large, setLarge] = useState(false);
  const action = useSaveAction();
  return <>
    <OutlineButton label={say('Add a photo (optional)', 'ഫോട്ടോ ചേർക്കാം (നിർബന്ധമില്ല)')} loading={action.pending}
      onPress={() => void action.save(async () => {
        setLarge(false);
        const picker = await import('expo-image-picker');
        const result = await picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.62, base64: true });
        if (result.canceled) return;
        const { base64, width, height } = result.assets[0];
        if (!base64 || base64.length > 4194304 || width * height > 20000000) return setLarge(true);
        await choose(base64);
      })} />
    {large && <Text style={styles.error}>{say('Choose a smaller photo (3 MB, 20 MP).', 'ചെറിയ ഫോട്ടോ തിരഞ്ഞെടുക്കുക (3 MB, 20 MP).')}</Text>}
    {action.failed && <Failure error={action.error} />}
  </>;
}

export function PhotoButton({ id, kind }: { id: string; kind: string }) {
  const action = useSaveAction();
  const { state, say } = useWords();
  return <>
    <OutlineButton label={say('View photo', 'ഫോട്ടോ കാണുക') + ' · ' + state(kind)} loading={action.pending}
      onPress={() => void action.save(async () => { await Linking.openURL((await photoLink(id)).url); })} />
    {action.failed && <Failure error={action.error} />}
  </>;
}
