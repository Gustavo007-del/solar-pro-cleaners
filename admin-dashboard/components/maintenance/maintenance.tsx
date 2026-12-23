'use client';

import { useDebounced } from '@/components/filters';
import { Empty, Failure, Field, Heading, Panel, Refresh, Resource } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useAction, useApi, useFilters } from '@/hooks/use-api';
import { label } from '@/lib/utils';
import { Work } from './jobs';
import { Contract, PlanEditor, VisitRow } from './plans';
import { type Dashboard, root } from './types';
import './maintenance.css';

const metrics: Record<string, string> = { active: 'Active plans', sales: 'Sales this month', revenue: 'Revenue this year',
  due: 'Due today', week: 'Next 7 days', overdue: 'Overdue', expiring: 'Expiring in 30 days', renewal: 'Renewal rate' };
const sections = ['members', 'calendar', 'customers', 'plans', 'payments', 'reports'];

export function Maintenance({ solar = false }: { solar?: boolean }) {
  const filters = useFilters({ q: '', status: '', section: solar ? 'solar' : 'members' });
  const { section, q, status } = filters.values;
  const search = useDebounced(q);
  const query = useApi<Dashboard>(root, { section, q: search, status, page: filters.page });
  const action = useAction();
  const options = solar ? ['pending', 'confirmed', 'assigned', 'in_progress', 'completed', 'cancelled'] :
    section === 'reports' ? ['assigned', 'in_progress', 'completed'] : section === 'calendar' ? ['today', 'week', 'overdue', 'requests'] :
      section === 'members' ? ['pending', 'active', 'paused', 'expired', 'cancelled', 'requests'] : [];
  function save(path: string, body: object) {
    if (!action.isPending) action.mutate({ path: root + path, method: 'POST', body });
  }
  return <>
    <Heading title={solar ? 'Solar Service' : 'AMC Management'}
      description={solar ? 'Use the booking to assign and start inspection. Send an estimate here, then record the approved work before closing the booking.' :
        'Confirm and assign visits in Bookings. Use Reports to start work, record findings and complete each visit.'}
      actions={<Refresh run={() => void query.refetch()} busy={query.isFetching} />} />
    <section className="care">
      {!solar && <div className="toolbar">{sections.map(k => <Button key={k} variant={k === section ? 'default' : 'outline'}
        onClick={() => { filters.set('section', k); filters.set('status', ''); filters.set('q', ''); action.reset(); }}>
        {k === 'customers' ? 'Enrol customer' : label(k)}</Button>)}</div>}
      {section !== 'plans' && <div className="toolbar">
        <Field label="Find customer"><input type="search" placeholder="Name or phone" value={q} onChange={e => filters.set('q', e.target.value)} /></Field>
        {!!options.length && <Field label="Show"><select value={status} onChange={e => filters.set('status', e.target.value)}>
          <option value="">All</option>{options.map(k => <option key={k} value={k}>{label(k)}</option>)}</select></Field>}
      </div>}
      {action.error && <Failure error={action.error} />}
      {action.isSuccess && <p role="status">Changes saved.</p>}
      <Resource query={query}>{data => {
        const count = data.jobs.length + data.customers.length + data.subscriptions.length;
        const visits = data.subscriptions.flatMap(m => m.visits.map(v => ({ m, v }))).filter(({ m, v }) => {
          if (status === 'requests') return !!v.requested_date;
          if (!status) return true;
          if (v.status === 'completed' || !['active', 'expired'].includes(m.status)) return false;
          const delta = (Date.parse(v.due) - Date.parse(data.today)) / 86400000;
          return status === 'week' ? delta >= 0 && delta < 7 : status === 'today' ? delta === 0 : delta < 0;
        }).sort((a, b) => a.v.due.localeCompare(b.v.due));
        return <>
          {!solar && <div className="care-stats">{Object.entries(metrics).map(([key, title]) =>
            <div key={key}>{title}<strong>{key === 'revenue' ? '₹' : ''}{data.metrics[key]?.toLocaleString('en-IN') ?? '—'}
              {key === 'renewal' && data.metrics[key] != null && '%'}</strong></div>)}</div>}
          <fieldset disabled={action.isPending}>
            {section === 'plans' && <>
              {data.plans.map(p => <PlanEditor key={p.id} plan={p} save={save} />)}
              <PlanEditor save={save} key={data.plans.length} />
            </>}
            {data.customers.map(c => <Panel key={c.id} title={c.name + ' · ' + c.phone + (c.capacity ? ' · ' + c.capacity + ' kW' : '')}>
              <form className="toolbar" onSubmit={e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                save('/subscriptions', { customer_id: c.id, plan_id: f.get('plan'), address: f.get('address') || null });
              }}>
                <Field label="Plan"><select name="plan" required>{data.plans.map(p => <option key={p.id} value={p.id}>
                  {p.name} · ₹{p.terms.capacities[String(c.capacity)] ?? p.terms.price}{p.published ? '' : ' · Private'}
                </option>)}</select></Field>
                <Field label="Address"><input name="address" maxLength={800} /></Field>
                <Button type="submit">Create pending plan</Button>
              </form>
            </Panel>)}
            {section === 'calendar' ? <Panel title="Visits by date" description="Sorted within this page of contracts. Open a booking to confirm or assign a technician.">
              <div className="panel-body">{visits.map(({ m, v }) => <div key={v.id}>
                <strong>{m.name} · {m.terms.name} · {m.status}</strong><VisitRow v={v} member={m} today={data.today} save={save} />
              </div>)}{!visits.length && <Empty />}</div>
            </Panel> : data.subscriptions.map(m => <Contract key={m.id} m={m} today={data.today} save={save} payments={section === 'payments'} />)}
            {data.jobs.map(j => <Work key={j.id} job={j} save={save} media={data.media} />)}
            {!count && section !== 'plans' && section !== 'calendar' && <Empty />}
          </fieldset>
          {section !== 'plans' && <div className="toolbar">
            <Button variant="outline" disabled={filters.page <= 1} onClick={() => filters.setPage(filters.page - 1)}>Previous</Button>
            <span>Page {filters.page}</span>
            <Button disabled={count < 20} onClick={() => filters.setPage(filters.page + 1)}>Next</Button>
          </div>}
        </>;
      }}</Resource>
    </section>
  </>;
}
