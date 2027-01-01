import WhatsAppSettingsClient from './whatsapp-settings-client';

// Always render fresh inside the dashboard (never serve a cached landing page here).
export const dynamic = 'force-dynamic';

export default function WhatsAppSettingsPage() {
  return <WhatsAppSettingsClient />;
}
