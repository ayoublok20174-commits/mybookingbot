import { LegalPage } from '@/components/legal';
export const metadata = { title: 'Refund Policy — Siyola' };
export default function Refund() {
  return (
    <LegalPage title="Refund Policy" updated="January 1, 2027">
      <h2>Monthly plans</h2>
      <p>If Siyola does not work for your business, email us within 14 days of your first payment and we will refund that payment in full.</p>
      <h2>Renewals</h2>
      <p>Renewals are refundable within 7 days if the service was not used during that period. After that, you may cancel anytime and keep access until the end of the paid month.</p>
      <h2>How to request</h2>
      <p>Email <a className="underline" href="mailto:servicekarfi@gmail.com">servicekarfi@gmail.com</a> from your account email. Approved refunds return to the original payment method within 5–10 business days.</p>
    </LegalPage>
  );
}
