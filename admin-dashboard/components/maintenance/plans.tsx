import { type FormEvent } from 'react';
import { Badge, Field, Panel, RecordLink } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { type Member, type Plan, type Save, type Visit } from './types';

const sizes = [3, 4, 5, 7, 10];
export function PlanEditor({ plan, save }: { plan?: Plan; save: Save }) {
  const terms = plan?.terms;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const capacities = Object.fromEntries(sizes.filter(n => f.get('kw' + n)).map(n => [n, Number(f.get('kw' + n))]));
    save('/plans', { id: plan?.id, name: f.get('name'), published: f.has('published'), terms: {
      price: Number(f.get('price')), visits: Number(f.get('visits')), checks: Number(f.get('checks')),
      priority: f.has('priority'), wiring: f.has('wiring'), discount: Number(f.get('discount')), capacities,
      benefits: String(f.get('benefits')).split('\n').map(v => v.trim()).filter(Boolean),
    } });
  }
  return <Panel title={plan?.name ?? 'New annual plan'} description={plan ? (plan.published ? 'Published' : 'Private · manual enrolment only') : 'Private plans can be used for custom agreements.'}>
    <form className="toolbar" onSubmit={submit}>
      <Field label="Plan name"><input name="name" required maxLength={100} defaultValue={plan?.name} /></Field>
      <Field label="Annual price (₹)"><input type="number" name="price" required min="0" defaultValue={terms?.price} /></Field>
      <Field label="Cleanings"><select name="visits" defaultValue={terms?.visits ?? 4}>{[1, 2, 3, 4, 6, 12].map(v => <option key={v}>{v}</option>)}</select></Field>
      <Field label="Combined checks"><input type="number" name="checks" min="1" max="12" required defaultValue={terms?.checks ?? 1} /></Field>
      <Field label="Labour discount (%)"><input type="number" name="discount" min="0" max="100" required defaultValue={terms?.discount ?? 0} /></Field>
      {sizes.map(n => <Field key={n} label={n + ' kW price (₹)'}><input type="number" name={'kw' + n} min="0" placeholder="Use base" defaultValue={terms?.capacities[n]} /></Field>)}
      <Field label="Extra benefits, one per line"><textarea name="benefits" defaultValue={terms?.benefits.join('\n')} /></Field>
      <label><input type="checkbox" name="priority" defaultChecked={terms?.priority} /> Priority</label>
      <label><input type="checkbox" name="wiring" defaultChecked={terms?.wiring} /> Wiring inspection</label>
      <label><input type="checkbox" name="published" defaultChecked={plan?.published} /> Publish to customers</label>
      <Button type="submit">Save plan</Button>
    </form>
  </Panel>;
}

export function VisitRow({ v, member, today, save }: { v: Visit; member: Member; today: string; save: Save }) {
  const missed = v.status !== 'completed' && (v.due < today || v.status === 'cancelled');
  return <div className="visit">
    <strong>{v.due} · {v.inspection ? 'Cleaning + checkup' : 'Cleaning'}</strong>
    <Badge value={v.status} />
    {missed && <Badge value="overdue" text="Follow up" />}
    {v.requested_date && <strong>Requested {v.requested_date}</strong>}
    {v.booking_id && <RecordLink href={'/bookings/' + v.booking_id}>Visit {v.number} · Booking</RecordLink>}
    {member.status === 'active' && ['pending', 'confirmed', 'cancelled', 'planned'].includes(v.status) &&
      <form onSubmit={e => {
        e.preventDefault();
        save('/visits/' + v.id, { due: new FormData(e.currentTarget).get('date') });
      }}>
        <input aria-label="New visit date" type="date" name="date" min={today} max={member.ends} required
          defaultValue={v.requested_date ?? v.due} />
        <Button size="sm" type="submit" variant="outline">Reschedule</Button>
      </form>}
  </div>;
}

export function Contract({ m, today, save, payments }: { m: Member; today: string; save: Save; payments: boolean }) {
  const path = '/subscriptions/' + m.id;
  const live = ['active', 'paused'].includes(m.status);
  function change(action: string, days?: number) {
    if (action === 'cancel' && !window.confirm('Cancel this plan and its pending visits? Payment history is retained.')) return;
    save(path + '/change', { action, days });
  }
  function activate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const discount = Number(f.get('discount'));
    if (window.confirm('Confirm receipt of ₹' + (m.price - discount) + ' and activate this annual plan today?')) {
      save(path + '/activate', { method: f.get('method'), reference: f.get('reference') || null, discount, address: f.get('address') || null });
    }
  }
  return <Panel title={m.name + ' · ' + m.terms.name} action={<Badge value={m.status} />}>
    <div className="panel-body">
      <RecordLink href={'/customers/' + m.customer_id}>{m.phone} · Customer</RecordLink>
      <p>₹{m.price} {m.starts && ' · ' + m.starts + ' to ' + m.ends} · {m.completed}/{m.terms.visits} cleanings · {m.checked}/{m.terms.checks} inspections</p>
      {m.address && <p>{m.address}</p>}
      {m.payment && <p><strong>Paid ₹{m.payment.amount}</strong> · {m.payment.paid_at.slice(0, 10)} · {m.payment.method} {m.payment.reference} · Receipt {m.payment.receipt}</p>}
      {m.request && <strong>Customer request · {m.request}</strong>}
      {!payments && <>
        {m.status === 'pending' && <form className="toolbar" onSubmit={activate}>
          <Field label="Received via"><select name="method"><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option></select></Field>
          <Field label="Reference (required for transfers)"><input name="reference" maxLength={100} /></Field>
          <Field label="Discount (₹)"><input name="discount" type="number" required defaultValue={0} min="0" max={m.price} /></Field>
          <Field label="Service address"><input name="address" maxLength={800} defaultValue={m.address ?? ''} /></Field>
          <Button type="submit">Record payment & activate</Button>
        </form>}
        <div className="toolbar">
          {live && <>
            <Button variant="outline" onClick={() => change(m.status === 'paused' ? 'resume' : 'pause')}>{m.status === 'paused' ? 'Resume' : 'Pause'}</Button>
            <form onSubmit={e => { e.preventDefault(); change('extend', Number(new FormData(e.currentTarget).get('days'))); }}>
              <input name="days" type="number" min={1} max={366} defaultValue={30} aria-label="Additional days" required />
              <Button type="submit" variant="outline">Extend by days</Button>
            </form>
          </>}
          {m.status === 'expired' && <Button onClick={() => change('renew')}>Create pending renewal</Button>}
          {m.request && <Button variant="outline" onClick={() => change('dismiss')}>Clear request</Button>}
          {(live || m.status === 'pending') && <Button variant="destructive" onClick={() => change('cancel')}>Cancel plan</Button>}
        </div>
        {!!m.visits.length && <details open={m.visits.some(v => !!v.requested_date)}>
          <summary>Visit calendar {m.visits.some(v => v.requested_date) && ' · Change requested'}</summary>
          {m.visits.map(v => <VisitRow key={v.id} member={m} v={v} today={today} save={save} />)}
        </details>}
        <details><summary>Contract history</summary>{m.history.map((item, i) => <p key={i}>{item.at.slice(0, 10)} · {item.event}</p>)}</details>
      </>}
    </div>
  </Panel>;
}
