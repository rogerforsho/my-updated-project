import type { Metadata } from 'next';
import PrivacyNoticeContent from '@/src/components/layout/PrivacyNoticeContent';
import PublicFooter from '@/src/components/layout/PublicFooter';

export const metadata: Metadata = {
  title: 'Privacy Notice',
  description: 'How Colegio de Montalban handles attendance selfies, GPS and practicum records under RA 10173.',
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-10 space-y-4 text-xs leading-relaxed text-slate-600">
        <h1 className="text-xl font-bold text-slate-900">Privacy Notice</h1>
        <PrivacyNoticeContent />
      </main>
      <PublicFooter />
    </div>
  );
}
