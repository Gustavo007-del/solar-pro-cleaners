import { useState, type FormEvent } from 'react';
import { Badge, Failure, Field, Panel, RecordLink, Resource } from '@/components/shared';
import { useApi, useAction } from '@/hooks/use-api';
import './maintenance.css';
import { Button } from '@/components/ui/button';
import { adminRequest } from '@/services/auth';
import { label } from '@/lib/utils';
import { type Job, type Save, root } from './types';

export function BookingWork({ id }: { id: string }) {
  const query = useApi<Job & { media: boolean }>(root + '/jobs/' + id);
  const action = useAction();
  return <div className="care">
    {action.error && <Failure error={action.error} />}
    <Resource query={query}>{job => <fieldset disabled={action.isPending}>
      <Work job={job} media={job.media} embedded
        save={(path, body) => action.mutate({ path: root + path, body, method: 'POST' })} />
    </fieldset>}</Resource>
  </div>;
}

export function Work({ job, save, media, embedded }: { job: Job; save: Save; media: boolean; embedded?: boolean }) {
  const { estimate, report, photos } = job;
  const [error, setError] = useState('');
  const path = '/jobs/' + job.id;
  const active = job.status === 'in_progress';
  function submit(e: FormEvent<HTMLFormElement>, quote: boolean) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (quote) save(path + '/estimate', { findings: f.get('findings'), inspection: Number(f.get('inspection')),
      labour: Number(f.get('labour')), parts: Number(f.get('parts')) });
    else save(path + '/report', { summary: f.get('summary'), final_charge: Number(f.get('charge')) });
  }
  async function view(id: string) {
    try {
      const data = await adminRequest<{ url: string }>(root + '/photos/' + id);
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch { setError('Unable to open photo. Please try again.'); }
  }
  function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const file = f.get('photo') as File;
    if (file.size > 3145728) return setError('Select a photo under 3 MB.');
    setError('');
    const reader = new FileReader();
    reader.onerror = () => setError('Cannot read this photo.');
    reader.onload = () => save(path + '/photo', { kind: f.get('kind'), data: String(reader.result).split(',')[1] });
    reader.readAsDataURL(file);
  }
  return <Panel title={job.name + ' · ' + label(job.category || job.service)} action={<Badge value={job.status} />}>
    <div className="panel-body">
      {!embedded && <RecordLink href={'/bookings/' + job.id}>{job.reference} · Manage booking & technician</RecordLink>}
      <p>{job.date || 'Date to confirm'} {job.priority && ' · Priority'} {job.discount > 0 && ' · ' + job.discount + '% labour discount'}</p>
      <p className="prewrap">{job.description}</p>
      {job.assignment_id && job.status === 'assigned' &&
        <Button onClick={() => save(path + '/progress', { assignment_id: job.assignment_id, action: 'start' })}>
          {job.category ? 'Start inspection' : 'Start visit'}
        </Button>}
      {estimate && <><strong>Estimate ₹{estimate.total} · {label(estimate.decision)}</strong>
        <p>{estimate.findings}</p><p>Inspection ₹{estimate.inspection} · Labour ₹{estimate.labour} · Parts ₹{estimate.parts}</p></>}
      {active && job.category && (!estimate || estimate.decision === 'declined') &&
        <form className="toolbar" onSubmit={e => submit(e, true)}>
          <Field label="Inspection findings"><textarea name="findings" required maxLength={500} /></Field>
          {['inspection', 'labour', 'parts'].map(k => <Field label={label(k) + ' (₹)'} key={k}>
            <input type="number" name={k} min="0" required defaultValue={0} /></Field>)}
          <Button type="submit">Send estimate for approval</Button>
        </form>}
      {report && <><strong>Final charges ₹{report.final_charge}</strong><p className="prewrap">{report.summary}</p>
        <a download={job.reference + '.txt'} href={'data:text/plain;charset=utf-8,' + encodeURIComponent(
          [job.reference, job.service, job.name, report.date, report.summary, '₹' + report.final_charge].join('\n'))}>Download report</a></>}
      {active && (!job.category || estimate?.decision === 'approved') &&
        <form className="toolbar" onSubmit={e => submit(e, false)}>
          <Field label="Work completed and recommendations"><textarea required name="summary" maxLength={3000} defaultValue={report?.summary} /></Field>
          <Field label="Final charges (₹)"><input name="charge" type="number" min="0" required max={estimate?.total ?? 0}
            defaultValue={report?.final_charge ?? estimate?.total ?? 0} /></Field>
          <Button type="submit">Save report</Button>
        </form>}
      {photos.map(p => <Button key={p.id} variant="outline" onClick={() => void view(p.id)}>View {p.kind} photo</Button>)}
      {media && active && <form className="toolbar" onSubmit={upload}>
        <Field label="Photo type"><select name="kind"><option value="before">Before</option><option value="after">After</option></select></Field>
        <Field label="Private JPEG or PNG"><input type="file" name="photo" accept="image/jpeg,image/png" required /></Field>
        <Button type="submit" variant="outline">Attach photo</Button>
      </form>}
      {error && <p role="alert">{error}</p>}
      {active && job.assignment_id && report &&
        <Button onClick={() => save(path + '/progress', { assignment_id: job.assignment_id, action: 'complete' })}>
          Complete booking & release report
        </Button>}
    </div>
  </Panel>;
}
