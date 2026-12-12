import type { Metadata } from 'next';
import Image from 'next/image';
import PublicFooter from '@/src/components/layout/PublicFooter';
import { SUPPORT_EMAIL } from '@/src/lib/contact';

export const metadata: Metadata = {
  title: 'Portal Authentication',
  description: 'Secure authentication gateway for Colegio de Montalban OJT Practicum System.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--background)]">
      <div className="relative flex-1 flex flex-col min-h-screen">
        <Image src="/cdm-building.png" alt="" fill priority sizes="100vw" className="object-cover select-none" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0A3824]/80 via-[#0A3824]/55 to-[#0A3824]/85" />

        <div className="relative z-10 flex-1 flex flex-col justify-between gap-8 p-6 sm:p-10">
          {/* Institutional brand */}
          <div className="flex items-center gap-3.5 select-none">
            <div className="w-12 h-12 rounded-xl bg-white border border-black/5 shadow-sm flex items-center justify-center shrink-0">
              <Image src="/logo.png" alt="Colegio de Montalban Seal" width={36} height={36} priority className="object-contain" />
            </div>
            <div className="leading-tight">
              <span className="text-xs font-medium block text-[#E4DBC4]">Official Practicum Portal</span>
              <span className="text-lg font-semibold block tracking-tight text-white">Colegio de Montalban</span>
              <span className="text-xs block mt-0.5 text-white/70">
                Institute of Computing Studies &bull; Institute of Business and Entrepreneurship
              </span>
            </div>
          </div>

          {/* Statement + form card */}
          <div className="grid lg:grid-cols-[1fr_28rem] gap-10 items-center max-w-6xl w-full mx-auto">
            <div className="hidden lg:block max-w-lg select-none">
              <h2 className="text-4xl xl:text-5xl font-semibold leading-[1.05] tracking-tight text-white">
                Empowering the Next Generation of Industry Leaders
              </h2>
              <p className="mt-5 text-base leading-relaxed text-white/80">
                A unified, cross-platform OJT monitoring system ensuring authentic milestone verification, punctuality tracking, and academic compliance for graduating students.
              </p>
            </div>
            <div className="flex flex-col rounded-[28px] bg-white/95 backdrop-blur-xl shadow-2xl p-7 sm:p-9">
              {children}
              <div className="mt-8 pt-4 border-t border-slate-100 flex items-center justify-between gap-3 text-xs text-slate-500">
                <span>Colegio de Montalban MIS</span>
                <div className="flex items-center gap-3">
                  <a href="/downloads/CdM-OJT-Portal-Setup.exe" download className="hover:text-[#0A3824] transition-colors">
                    Desktop App (.exe)
                  </a>
                  <span>&bull;</span>
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-[#0A3824] transition-colors">
                    Support
                  </a>
                </div>
              </div>
            </div>
          </div>

          {/* Legal footnote */}
          <div className="text-xs flex flex-wrap items-center justify-between gap-2 text-white/70 select-none">
            <span>Rodriguez, Rizal &bull; Kasiglahan Village</span>
            <span>RA 10173 (Data Privacy) &bull; ISO/IEC 25010:2023</span>
          </div>
        </div>
      </div>

      {/* Interactive Multi-Column Directory Footer with Modals (Guides, Privacy, Terms, ISO Evaluator Docs) */}
      <PublicFooter />
    </div>
  );
}
