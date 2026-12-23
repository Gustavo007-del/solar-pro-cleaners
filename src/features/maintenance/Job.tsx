import { Text } from 'react-native';
import { AppCard } from '@/components/surfaces/AppCard';
import { PrimaryButton, OutlineButton } from '@/components/buttons/Buttons';
import { useSaveAction } from '@/hooks/useSaveAction';
import { send, useJob, useWords } from './api';
import { Download, Failure, PhotoButton, PhotoPicker, styles as s, uploadPhoto } from './common';

export function Job({ id }: { id: string }) {
  const { data, refresh, failed, error } = useJob(id);
  const { say, date, state } = useWords();
  const action = useSaveAction();
  if (failed) return <><Failure error={error} /><OutlineButton label={say('Retry', 'വീണ്ടും ശ്രമിക്കുക')} onPress={refresh} /></>;
  if (!data) return null;
  const { estimate, report, photos, status } = data;
  function decide(decision: string) {
    void action.save(async () => {
      await send('jobs/' + id + '/decision', { decision, estimate_id: estimate?.id });
      refresh();
    });
  }
  return <AppCard style={s.mint}>
    <Text style={s.title}>{data.category ? say('Solar Service', 'സോളാർ സർവീസ്') : say('Included in your plan', 'പദ്ധതിയിൽ ഉൾപ്പെടുന്നു')}</Text>
    {estimate && <>
      <Text style={s.accent}>{say('Estimate', 'എസ്റ്റിമേറ്റ്')} · {state(estimate.decision)}</Text>
      <Text style={s.text}>{estimate.findings}</Text>
      <Text style={s.text}>{say('Inspection', 'പരിശോധന')} ₹{estimate.inspection} · {say('Labour', 'കൂലി')} ₹{estimate.labour} (−{data.discount}%) · {say('Parts', 'പാർട്സ്')} ₹{estimate.parts}</Text>
      <Text style={s.title}>{say('Total', 'ആകെ')} ₹{estimate.total}</Text>
      {estimate.decision === 'pending' && status === 'in_progress' && <>
        <PrimaryButton label={say('Approve repair', 'അറ്റകുറ്റപ്പണി അംഗീകരിക്കുക') + ' · ₹' + estimate.total} loading={action.pending} onPress={() => decide('approved')} />
        <OutlineButton label={say('Decline estimate', 'നിരസിക്കുക')} disabled={action.pending} onPress={() => decide('declined')} />
      </>}
      {action.failed && <Failure error={action.error} />}
    </>}
    {report && <>
      <Text style={s.title}>{say('Service report', 'സർവീസ് റിപ്പോർട്ട്')} · ₹{report.final_charge}</Text>
      <Text selectable style={s.text}>{report.summary}</Text>
      <Download label={say('Save report', 'റിപ്പോർട്ട് സൂക്ഷിക്കുക')} name={data.reference}
        contents={['Solar Care', data.service, data.reference, data.name, date(report.date), estimate?.findings, report.summary, '₹' + report.final_charge].join('\n')} />
    </>}
    {photos.map(p => <PhotoButton key={p.id} {...p} />)}
    {data.media && data.category && !['completed', 'cancelled'].includes(status) && photos.filter(p => p.kind === 'issue').length < 3 &&
      <PhotoPicker choose={async value => { await uploadPhoto(id, value); refresh(); }} />}
    {!report && <OutlineButton label={say('Refresh service details', 'വിവരങ്ങൾ പുതുക്കുക')} onPress={refresh} />}
  </AppCard>;
}
