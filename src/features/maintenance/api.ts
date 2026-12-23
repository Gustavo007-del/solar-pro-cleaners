import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useBookingResource } from '@/features/booking/hooks/useBookingResource';
import { formatBookingDate } from '@/features/booking/utils/bookingDate';
import { useApplication } from '@/providers/ApplicationProvider';
import { customerRequest } from '@/services/api/session';

const terms = z.object({
  visits: z.number(), checks: z.number(), discount: z.number(), price: z.number(),
  priority: z.boolean(), wiring: z.boolean(), benefits: z.array(z.string()),
  capacities: z.record(z.string(), z.number()),
});
const visit = z.object({
  id: z.uuid(), number: z.number(), inspection: z.boolean(), due: z.string(), booking_id: z.uuid().nullable(),
  status: z.string(), requested_date: z.string().nullable(), service_date: z.string().nullable(),
});
const subscription = z.object({
  id: z.uuid(), status: z.string(), request: z.string().nullable(), terms: terms.extend({ name: z.string() }),
  price: z.number(), starts: z.string().nullable(), ends: z.string().nullable(), visits: z.array(visit),
  completed: z.number(), checked: z.number(),
  payment: z.object({ amount: z.number(), receipt: z.string(), method: z.string(), paid_at: z.string() }).nullable(),
});
const overview = z.object({
  today: z.string(), capacity: z.number().nullable(), last_cleaned: z.string().nullable(),
  last_inspection: z.string().nullable(), inverter_issue: z.boolean(), media: z.boolean(),
  plans: z.array(z.object({ id: z.uuid(), name: z.string(), terms })),
  subscriptions: z.array(subscription),
});
const job = z.object({
  reference: z.string(), category: z.string().nullable(), service: z.string(), name: z.string(), status: z.string(),
  discount: z.number(), media: z.boolean(), photos: z.array(z.object({ id: z.uuid(), kind: z.string() })),
  estimate: z.object({ id: z.uuid(), findings: z.string(), inspection: z.number(), labour: z.number(),
    parts: z.number(), total: z.number(), decision: z.string() }).nullable(),
  report: z.object({ summary: z.string(), date: z.string(), final_charge: z.number() }).nullable(),
});
export type Overview = z.infer<typeof overview>;
export type Contract = z.infer<typeof subscription>;
export type Benefits = z.infer<typeof terms>;

export function useCare() {
  const { profile } = useApplication();
  const read = useCallback(() => customerRequest('/maintenance', overview), []);
  return useBookingResource(profile?.customerId, read);
}
export function useJob(id: string) {
  const read = useCallback(() => customerRequest(`/maintenance/jobs/${id}`, job), [id]);
  return useBookingResource(id, read);
}
export function send(path: string, body: object) {
  return customerRequest(`/maintenance/${path}`, z.object({ id: z.uuid() }), { method: 'POST', body, timeoutMs: 45000 });
}
export const photoLink = (id: string) => customerRequest(`/maintenance/photos/${id}`, z.object({ url: z.url() }));
export const maintenanceIds = ['621a2071-c190-445b-a2af-c28857b90001', '621a2071-c190-445b-a2af-c28857b90002'];

export function useWords() {
  const { i18n } = useTranslation();
  const ml = i18n.language.startsWith('ml');
  const say = (english: string, malayalam: string) => ml ? malayalam : english;
  const date = (value?: string | null) => value ? formatBookingDate(value, i18n.language) : '—';
  const states: Record<string, string> = {
    active: 'സജീവം', pending: 'സ്ഥിരീകരണം കാത്തിരിക്കുന്നു', cancelled: 'റദ്ദാക്കി', paused: 'നിർത്തിവച്ചു',
    expired: 'കാലാവധി കഴിഞ്ഞു', confirmed: 'സ്ഥിരീകരിച്ചു', assigned: 'ടെക്നീഷ്യനെ നിയോഗിച്ചു',
    planned: 'പദ്ധതിയിട്ടത്', in_progress: 'പുരോഗമിക്കുന്നു', completed: 'പൂർത്തിയായി',
    approved: 'അംഗീകരിച്ചു', declined: 'നിരസിച്ചു', issue: 'പ്രശ്നം', before: 'മുമ്പ്', after: 'ശേഷം',
  };
  return { say, date, state: (key: string) => ml && states[key] ? states[key] : key.replaceAll('_', ' ') };
}

export function signals(data?: Overview) {
  const plan = data?.subscriptions[0];
  const next = plan?.status === 'active' ? plan.visits.find(v => v.status !== 'completed') : undefined;
  const until = next && data ? (Date.parse(next.due) - Date.parse(data.today)) / 86400000 : Infinity;
  const cleaned = data?.last_cleaned;
  return { next, plan, until, scene: {
    due: until <= 7, inverter: Boolean(data?.inverter_issue), completed: cleaned ?? '',
    recent: Boolean(cleaned && data && Date.parse(data.today) - Date.parse(cleaned) < 30 * 86400000),
  } };
}
