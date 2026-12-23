export type Terms = {
  price: number; capacities: Record<string, number>; visits: number; checks: number;
  priority: boolean; discount: number; wiring: boolean; benefits: string[];
};
export type Plan = { id: string; name: string; published: boolean; terms: Terms };
export type Visit = {
  id: string; due: string; number: number; inspection: boolean; status: string;
  booking_id: string | null; requested_date: string | null; service_date: string | null;
};
export type Member = {
  id: string; customer_id: string; name: string; phone: string; status: string; request: string | null;
  terms: Terms & { name: string }; starts: string; ends: string; price: number; completed: number;
  checked: number; address: string | null; visits: Visit[]; history: { event: string; at: string }[];
  payment: { amount: number; method: string; reference: string | null; receipt: string; paid_at: string } | null;
};
export type Job = {
  assignment_id: string | null;
  id: string; name: string; reference: string; service: string; date: string | null; status: string;
  category: string | null; priority: boolean; discount: number; description: string;
  photos: { id: string; kind: string }[];
  estimate: { findings: string; inspection: number; labour: number; parts: number; total: number; decision: string } | null;
  report: { summary: string; final_charge: number; date: string } | null;
};
export type Dashboard = {
  today: string; media: boolean; plans: Plan[]; subscriptions: Member[]; jobs: Job[];
  metrics: Record<string, number | null>;
  customers: { id: string; name: string; phone: string; capacity: number | null }[];
};
export const root = '/admin/maintenance';
export type Save = (path: string, data: object) => void;
