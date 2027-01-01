import { LegalPage } from '@/components/legal';
export const metadata = { title: 'Copyright — Siyola' };
export default function Copyright() {
  return (
    <LegalPage title="Copyright Notice" updated="January 1, 2027">
      <p>© 2027 Siyola. All rights reserved.</p>
      <p>The Siyola name, logo, website design, software and documentation are protected by copyright and may not be copied, redistributed or used to create competing services without written permission.</p>
      <h2>Your content</h2>
      <p>Content you upload to teach your bot (texts, files, product data) remains yours. You grant Siyola a limited licence to process it solely to operate your bot.</p>
      <h2>Trademarks</h2>
      <p>WhatsApp and Meta are trademarks of Meta Platforms, Inc. Siyola is not affiliated with or endorsed by Meta.</p>
      <h2>Copyright concerns</h2>
      <p>If you believe content on Siyola infringes your rights, contact <a className="underline" href="mailto:servicekarfi@gmail.com">servicekarfi@gmail.com</a> with details and we will review promptly.</p>
    </LegalPage>
  );
}
