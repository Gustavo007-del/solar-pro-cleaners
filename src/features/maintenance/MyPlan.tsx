import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PrimaryButton, OutlineButton, TextButton } from '@/components/buttons/Buttons';
import { FormScrollContainer, ScreenContainer } from '@/components/layout/Containers';
import { AppCard } from '@/components/surfaces/AppCard';
import { AppTextInput } from '@/components/forms/TextFields';
import { appRoutes } from '@/constants/routes';
import { BookingDateField } from '@/features/booking/components/BookingDateField';
import { parseBookingDate } from '@/features/booking/utils/bookingDate';
import { useSaveAction } from '@/hooks/useSaveAction';
import { send, signals, useCare, useWords, type Benefits, type Contract, type Overview } from './api';
import { Download, Failure, openJob, styles as s } from './common';

export function PlanCard({ data }: { data?: Overview }) {
  const { say, date, state } = useWords();
  const { plan, next, until } = signals(data);
  return <AppCard style={s.mint}>
    <Text style={s.title}>{plan ? plan.terms.name + ' · ' + state(plan.status) : say('Annual care plan', 'വാർഷിക പരിപാലന പദ്ധതി')}</Text>
    {plan?.ends ? <>
      <Text style={s.text}>{plan.completed}/{plan.terms.visits} {say('visits completed', 'സന്ദർശനങ്ങൾ പൂർത്തിയായി')} · {say('Ends', 'അവസാനം')} {date(plan.ends)}</Text>
      {next && <Text style={until < 0 ? s.error : s.accent}>
        {until < 0 ? say('Visit overdue', 'സന്ദർശനം വൈകി') : say('Next visit', 'അടുത്ത സന്ദർശനം')} · {date(next.due)}
      </Text>}
    </> : <Text style={s.text}>{plan ? say('Our team will call to arrange payment.', 'പണമടയ്ക്കാൻ ഞങ്ങൾ വിളിക്കും.')
      : say('We schedule your cleanings and checkups for you.', 'ക്ലീനിങ്ങും പരിശോധനയും ഞങ്ങൾ ക്രമീകരിക്കും.')}</Text>}
    <PrimaryButton label={plan ? say('Manage plan', 'പദ്ധതി കാണുക') : say('Explore plans', 'പദ്ധതികൾ കാണുക')}
      onPress={() => router.navigate(appRoutes.myPlan)} />
  </AppCard>;
}

function Coverage({ terms }: { terms: Benefits }) {
  const { say } = useWords();
  return <View style={s.stack}>
    <Text style={s.text}>{terms.visits} {say('cleanings', 'ക്ലീനിങ്')} · {terms.checks} {say('system checks', 'പരിശോധനകൾ')}</Text>
    <Text style={s.text}>{terms.wiring ? say('Inverter and wiring inspection', 'ഇൻവെർട്ടർ, വയറിങ് പരിശോധന') :
      say('Inverter inspection', 'ഇൻവെർട്ടർ പരിശോധന')}</Text>
    {terms.priority && <Text style={s.accent}>{say('Priority service', 'മുൻഗണന സേവനം')}</Text>}
    {!!terms.discount && <Text style={s.accent}>{terms.discount}% {say('off repair labour', 'റിപ്പയർ കൂലിയിൽ ഇളവ്')}</Text>}
    {terms.benefits.map((item, i) => <Text key={i} style={s.text}>• {item}</Text>)}
    <Text style={s.text}>{say('Spare parts cost extra.', 'സ്പെയർ പാർട്സിന് അധിക ചാർജ്.')}</Text>
  </View>;
}

function Membership({ plan, refresh, current }: { plan: Contract; refresh: () => void; current: boolean }) {
  const { say, date, state } = useWords();
  const [editing, edit] = useState('');
  const [requested, setRequested] = useState('');
  const action = useSaveAction();
  const { payment, terms } = plan;
  function submit(path: string, body: object) {
    void action.save(async () => { await send(path, body); edit(''); refresh(); });
  }
  return <AppCard style={s.stack}>
    <Text style={s.title}>{terms.name} · {state(plan.status)}</Text>
    {plan.starts && <Text style={s.text}>{date(plan.starts)} – {date(plan.ends)}</Text>}
    {current && <Coverage terms={terms} />}
    {payment ? <>
      <Text style={s.accent}>{terms.visits - plan.completed} {say('cleanings left', 'ക്ലീനിങ് ബാക്കി')} · {terms.checks - plan.checked} {say('checks left', 'പരിശോധന ബാക്കി')}</Text>
      <Download label={say('Save receipt', 'രസീത് സൂക്ഷിക്കുക') + ' · ₹' + payment.amount} name={payment.receipt}
        contents={['Solar Care', terms.name, payment.receipt, date(payment.paid_at), payment.method, '₹' + payment.amount].join('\n')} />
    </> : <Text style={s.text}>₹{plan.price} · {plan.status === 'pending' && say('We will call you about payment.', 'പണമടയ്ക്കാൻ ഞങ്ങൾ വിളിക്കും.')}</Text>}
    {plan.visits.map(v => <View key={v.id} style={s.divider}>
      <Text style={s.accent}>{date(v.due)} · {state(v.status)}</Text>
      <Text style={s.text}>{v.inspection ? say('Cleaning + checkup', 'ക്ലീനിങ് + പരിശോധന') : say('Cleaning', 'ക്ലീനിങ്')}</Text>
      {v.booking_id && <OutlineButton label={v.status === 'completed' ? say('View report', 'റിപ്പോർട്ട് കാണുക') :
        say('Booking & technician', 'ബുക്കിങ് വിവരങ്ങൾ')} onPress={() => openJob(v.booking_id!)} />}
      {v.requested_date && <Text style={s.text}>{say('Requested', 'അഭ്യർത്ഥിച്ചു')} · {date(v.requested_date)}</Text>}
      {plan.status === 'active' && !['completed', 'in_progress'].includes(v.status) &&
        (editing === v.id ? <>
          <BookingDateField value={requested} disabled={action.pending} onChange={setRequested} />
          <PrimaryButton disabled={!parseBookingDate(requested)} loading={action.pending} label={say('Request new date', 'പുതിയ തീയതി ചോദിക്കുക')}
            onPress={() => submit('visits/' + v.id, { due: parseBookingDate(requested) })} />
          <TextButton label={say('Close', 'അടയ്ക്കുക')} onPress={() => edit('')} />
          {action.failed && <Failure error={action.error} />}
        </> : <TextButton label={say('Change date', 'തീയതി മാറ്റുക')} onPress={() => { edit(v.id); setRequested(''); }} />)}
    </View>)}
    {current && plan.status !== 'cancelled' && <View style={s.divider}>
      {plan.request ? <Text style={s.accent}>{plan.request === 'renew' ? say('Renewal requested', 'പുതുക്കാൻ അപേക്ഷിച്ചു') :
        say('Cancellation requested', 'റദ്ദാക്കാൻ അപേക്ഷിച്ചു')}</Text> : <>
        {plan.starts && <OutlineButton label={say('Request renewal', 'പുതുക്കാൻ അപേക്ഷിക്കുക')} disabled={action.pending}
          onPress={() => submit('subscriptions/' + plan.id + '/request', { action: 'renew' })} />}
        {plan.status !== 'expired' && <TextButton label={say('Request cancellation', 'റദ്ദാക്കാൻ അപേക്ഷിക്കുക')} disabled={action.pending}
          onPress={() => submit('subscriptions/' + plan.id + '/request', { action: 'cancel' })} />}
      </>}
      {action.failed && !editing && <Failure error={action.error} />}
    </View>}
  </AppCard>;
}

export function MyPlan() {
  const { t } = useTranslation();
  const { data, refresh, loading, failed, error } = useCare();
  const { say } = useWords();
  const action = useSaveAction();
  const [address, setAddress] = useState('');
  const current = data?.subscriptions[0];
  const explore = !current || ['expired', 'cancelled'].includes(current.status);
  return <ScreenContainer edges={['top', 'left', 'right']}>
    <FormScrollContainer contentContainerStyle={s.page}>
      <Text accessibilityRole="header" style={s.hero}>{t('nav.myPlan')}</Text>
      {loading && <ActivityIndicator />}
      {failed && <><Failure error={error} /><OutlineButton label={say('Retry', 'വീണ്ടും ശ്രമിക്കുക')} onPress={refresh} /></>}
      {current && <Membership plan={current} current refresh={refresh} key={current.id} />}
      {data && explore && <>
        <Text style={s.text}>{say('12 months of scheduled cleaning and checkups. We call to confirm payment and visits.',
          '12 മാസത്തെ ക്ലീനിങ്ങും പരിശോധനയും. പണമടയ്ക്കലും സന്ദർശനവും ഫോണിലൂടെ സ്ഥിരീകരിക്കും.')}</Text>
        {!data.plans.length ? <OutlineButton label={say('Ask us about plans', 'പദ്ധതികൾ അറിയാൻ ബന്ധപ്പെടുക')} onPress={() => router.navigate(appRoutes.contact)} /> :
          <AppTextInput value={address} onChangeText={setAddress} maxLength={800} label={say('Service address (optional)', 'വിലാസം (നിർബന്ധമില്ല)')} />}
        {data.plans.map(p => <AppCard key={p.id} style={s.stack}>
          <Text style={s.title}>{p.name} · ₹{p.terms.capacities[String(data.capacity)] ?? p.terms.price} / {say('year', 'വർഷം')}</Text>
          <Coverage terms={p.terms} />
          <PrimaryButton label={say('Request plan', 'അപേക്ഷിക്കുക')} disabled={action.pending}
            onPress={() => void action.save(async () => {
              await send('subscriptions', { plan_id: p.id, address: address.trim() || null }); refresh();
            })} />
          {action.failed && <Failure error={action.error} />}
        </AppCard>)}
      </>}
      <OutlineButton label={t('serviceRequest.title')} onPress={() => router.navigate(appRoutes.serviceRequest)} />
      {!!data && data.subscriptions.length > 1 && <Text style={s.title}>{say('Previous plans', 'മുൻ പദ്ധതികൾ')}</Text>}
      {data?.subscriptions.slice(1).map(p => <Membership key={p.id} plan={p} current={false} refresh={refresh} />)}
    </FormScrollContainer>
  </ScreenContainer>;
}
