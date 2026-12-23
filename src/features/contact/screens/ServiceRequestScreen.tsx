import { router } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PrimaryButton, OutlineButton } from '@/components/buttons/Buttons';
import { AppTextArea, AppTextInput } from '@/components/forms/TextFields';
import { FormScrollContainer, ScreenContainer } from '@/components/layout/Containers';
import { AppHeader } from '@/components/layout/Headers';
import { appRoutes } from '@/constants/routes';
import { BookingDateField } from '@/features/booking/components/BookingDateField';
import { useLocationCapture } from '@/features/booking/hooks/useLocationCapture';
import { parseBookingDate } from '@/features/booking/utils/bookingDate';
import { useApplication } from '@/providers/ApplicationProvider';
import { useSaveAction } from '@/hooks/useSaveAction';
import { colors, radius, spacing } from '@/theme';
import { send, useCare, useWords } from '@/features/maintenance/api';
import { Failure, PhotoPicker, styles as s, uploadPhoto } from '@/features/maintenance/common';
import type { LocationCoordinates } from '@/types/booking';

export function ServiceRequestScreen() {
  const { t } = useTranslation();
  const { say } = useWords();
  const { profile } = useApplication();
  const care = useCare();
  const location = useLocationCapture();
  const action = useSaveAction();
  const [key, setKey] = useState(() => randomUUID());
  const [category, choose] = useState('');
  const [description, describe] = useState('');
  const [address, setAddress] = useState('');
  const [coords, setCoords] = useState<LocationCoordinates>();
  const [date, setDate] = useState('');
  const [photo, setPhoto] = useState('');
  const [attempt, setAttempt] = useState(false);
  const categories = {
    damage: say('Panel damage', 'പാനൽ കേടുപാട്'), generation: say('Low generation', 'ഉൽപ്പാദനം കുറവ്'),
    inverter: say('Inverter', 'ഇൻവെർട്ടർ'), battery: say('Battery', 'ബാറ്ററി'),
    wiring: say('Wiring / electrical', 'വയറിംഗ്'), inspection: say('System check', 'പരിശോധന'),
    maintenance: say('Maintenance', 'പരിപാലനം'), technical: t('serviceRequest.technical'), complaint: t('serviceRequest.complaint'),
  };

  function submit() {
    setAttempt(true);
    const day = parseBookingDate(date);
    if (!description.trim() || !category || (date.trim() && !day)) return;
    void action.save(async () => {
      const line = address.trim();
      const { id } = await send('service', {
        request_key: key, category, description: description.trim(), service_date: day,
        address: coords || line ? { ...coords, address_line: line || null,
          location_source: coords ? (line ? 'gps_with_manual_address' : 'gps') : 'manual' } : null,
      });
      if (photo) {
        try { await uploadPhoto(id, photo); }
        catch { Alert.alert(say('Booking saved. Add your photo again in booking details.', 'ബുക്കിംഗ് ലഭിച്ചു. ഫോട്ടോ വീണ്ടും ചേർക്കുക.')); }
      }
      location.cancelCapture();
      setKey(randomUUID()); choose(''); describe(''); setAddress(''); setCoords(undefined);
      setDate(''); setPhoto(''); setAttempt(false);
      router.replace({ pathname: appRoutes.bookingDetails, params: { bookingId: id } });
    });
  }

  return <ScreenContainer edges={['top', 'left', 'right']}>
    <AppHeader title={t('serviceRequest.title')} onBack={() => router.canGoBack() ? router.back() : router.navigate(appRoutes.home)} />
    <FormScrollContainer contentContainerStyle={s.page}>
      <Text style={s.text}>{profile?.fullName} · {profile?.primaryPhone}</Text>
      <Text style={s.title}>{say('What needs attention?', 'എന്താണ് പ്രശ്നം?')}</Text>
      <View accessibilityRole="radiogroup" style={s.row}>{Object.entries(categories).map(([value, label]) =>
        <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: category === value }}
          onPress={() => choose(value)} style={{ borderRadius: radius.lg, borderWidth: 1, minHeight: 48,
            padding: spacing.sm, justifyContent: 'center', borderColor: category === value ? colors.primary : colors.outline,
            backgroundColor: category === value ? colors.mint : colors.surface }}>
          <Text style={s.text}>{category === value ? '✓ ' : ''}{label}</Text>
        </Pressable>)}</View>
      {attempt && !category && <Text style={s.error}>{t('serviceRequest.choose')}</Text>}
      <AppTextArea label={t('serviceRequest.details')} value={description} onChangeText={describe} maxLength={500}
        error={attempt && !description.trim() ? t('serviceRequest.enterDetails') : undefined} />
      {care.data?.media && (photo ? <OutlineButton label={say('Photo attached · Remove', 'ഫോട്ടോ നീക്കുക')} onPress={() => setPhoto('')} />
        : <PhotoPicker choose={async value => setPhoto(value)} />)}
      <BookingDateField value={date} onChange={setDate} disabled={action.pending} />
      <AppTextInput label={say('Address (optional)', 'വിലാസം (നിർബന്ധമില്ല)')} value={address} maxLength={800} onChangeText={setAddress} />
      <OutlineButton label={coords ? say('Remove GPS location', 'ലൊക്കേഷൻ നീക്കുക') : t('booking.form.useLocation')}
        loading={location.loading} onPress={() => coords ? setCoords(undefined) : void location.capture(c => setCoords(c.coordinates))} />
      {location.failure && <><Text style={s.text}>{t(`booking.location.failure.${location.failure}`)}</Text>
        <OutlineButton label={t('booking.location.settings')} onPress={() => void Linking.openSettings()} /></>}
      <Text style={s.text}>{t('serviceRequest.instructions')}</Text>
      {action.failed && <Failure error={action.error} />}
      <PrimaryButton label={t('serviceRequest.open')} loading={action.pending} onPress={submit} />
    </FormScrollContainer>
  </ScreenContainer>;
}
