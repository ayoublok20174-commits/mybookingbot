import { LegalPage } from '@/components/legal';
export const metadata = { title: 'Privacy Policy — Siyola' };
export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="January 1, 2027">
      <p>Siyola provides a WhatsApp automation service for businesses. This policy explains what data we process and why.</p>
      <h2>Data we process</h2>
      <ul>
        <li>Account data: name, email, store details you provide.</li>
        <li>Business content you teach your bot: texts, files, products and prices.</li>
        <li>Customer conversations sent to your WhatsApp number, processed to answer, book and take orders on your behalf.</li>
        <li>WhatsApp connection credentials you save, stored securely and never shown back in the dashboard.</li>
      </ul>
      <h2>How we use it</h2>
      <p>Only to operate your bot, show your dashboard, secure your account and improve reliability. We do not sell personal data. AI answers are generated from your own business content.</p>
      <h2>Sharing</h2>
      <p>We use infrastructure and AI providers (hosting, database, Meta WhatsApp, AI models) strictly to deliver the service. Each store owner sees only their own data; row-level security enforces this.</p>
      <h2>Your rights</h2>
      <p>You may request access, correction or deletion of your data at any time by emailing us. Deleting your store deletes its content and conversations.</p>
      <h2>Security</h2>
      <p>Passwords are handled by our authentication provider, access tokens are encrypted at rest in our database layer, and webhook signatures are verified before any message is processed.</p>
    </LegalPage>
  );
}
