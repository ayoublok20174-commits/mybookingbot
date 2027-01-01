import { LegalPage } from '@/components/legal';
export const metadata = { title: 'Terms of Service — Siyola' };
export default function Terms() {
  return (
    <LegalPage title="Terms of Service" updated="January 1, 2027">
      <p>By using Siyola you agree to these terms.</p>
      <h2>The service</h2>
      <p>Siyola connects your WhatsApp Business number to an AI assistant that answers customers, takes bookings and orders using content you provide. You are responsible for the accuracy of that content and for your Meta WhatsApp account.</p>
      <h2>Acceptable use</h2>
      <ul>
        <li>No spam, unsolicited bulk messaging, or content that violates Meta WhatsApp policies or the law.</li>
        <li>Only message customers within Meta's rules (24-hour window and approved templates).</li>
        <li>Keep your credentials secret; activity under your account is your responsibility.</li>
      </ul>
      <h2>Plans and billing</h2>
      <p>Plans are billed monthly in USD as shown on the pricing page. You may cancel at any time; access continues until the end of the paid period.</p>
      <h2>Availability</h2>
      <p>We work to keep Siyola available 24/7 but do not guarantee uninterrupted service, including outages of Meta, AI or hosting providers. AI answers may occasionally be imperfect; human handoff is provided for that reason.</p>
      <h2>Liability</h2>
      <p>To the extent permitted by law, Siyola is not liable for indirect losses arising from use of the service. Our total liability is limited to fees paid in the last three months.</p>
    </LegalPage>
  );
}
