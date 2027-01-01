import Link from 'next/link';
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-14">
      <Link href="/" className="text-sm font-medium text-brand-700 hover:underline">← Siyola</Link>
      <h1 className="mt-4 text-3xl font-bold text-ink">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">Last updated: {updated}</p>
      <div className="mt-8 space-y-5 leading-relaxed text-slate-700 [&_h2]:pt-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink [&_ul]:list-disc [&_ul]:ps-5">
        {children}
      </div>
      <footer className="mt-14 border-t border-slate-100 pt-6 text-sm text-slate-500">
        Questions? <a className="underline" href="mailto:servicekarfi@gmail.com">servicekarfi@gmail.com</a>
      </footer>
    </main>
  );
}
