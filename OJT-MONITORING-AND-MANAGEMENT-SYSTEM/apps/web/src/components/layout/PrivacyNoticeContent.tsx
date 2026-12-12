import { DPO_EMAIL, DPO_NAME, DPO_TITLE, SUPPORT_EMAIL } from '@/src/lib/contact';
import { MEDIA_RETENTION_MONTHS, PRIVACY_NOTICE_VERSION } from '@ojt/shared';

// One copy of the notice, shown on /privacy and in the footer modal. Keep it in step with the RLS rules and the purge job (docs/adr/0017).
export default function PrivacyNoticeContent() {
  return (
    <>
      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs">
        <strong>Commitment to Privacy:</strong> Colegio de Montalban protects the personal and sensitive data processed in the On-the-Job Training Monitoring &amp; Management Portal, under Republic Act No. 10173 (Data Privacy Act of 2012). Notice version {PRIVACY_NOTICE_VERSION}.
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-900 mb-1">1. Information We Collect</h4>
        <ul className="list-disc list-inside mt-1 space-y-1 text-slate-600">
          <li><strong>Identification:</strong> student number, name, email address, department (ICS / IBE), program, section, and photos of your student ID.</li>
          <li><strong>Attendance selfies:</strong> a front-camera photo taken at Time-In and Time-Out to confirm it is you. This is sensitive personal data.</li>
          <li><strong>GPS location:</strong> latitude, longitude and distance from your workplace at the moment you clock in or out. This is sensitive personal data.</li>
          <li><strong>Practicum records:</strong> credited hours, reports, evaluations and messages.</li>
        </ul>
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-900 mb-1">2. Why We Use It</h4>
        <p>To verify that you rendered your required practicum hours at your assigned workplace, to detect fraudulent attendance, and to report your progress to your OJT Coordinator. We do not use selfies or GPS for any other purpose, and we do not sell or share them with third parties.</p>
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-900 mb-1">3. Who Can See Your Selfies and GPS</h4>
        <ul className="list-disc list-inside mt-1 space-y-1 text-slate-600">
          <li><strong>You:</strong> your own photos and records.</li>
          <li><strong>Your assigned Supervisor:</strong> only while you are assigned to their company.</li>
          <li><strong>OJT Coordinator:</strong> only for students in the ICS and/or IBE departments the Coordinator has been granted.</li>
          <li><strong>OJT Advisor:</strong> can see hours and attendance times, but not selfies or GPS coordinates.</li>
          <li><strong>Super Admin:</strong> cannot see selfies, GPS or attendance records.</li>
        </ul>
        <p className="mt-1">Photos are stored in a private bucket and opened only through short-lived links (5 minutes) after a permission check. Database access is limited by PostgreSQL Row-Level Security.</p>
      </div>

      <div id="retention">
        <h4 className="text-xs font-bold text-slate-900 mb-1">4. How Long We Keep It</h4>
        <p>
          Selfie photos and raw GPS coordinates are permanently deleted {MEDIA_RETENTION_MONTHS} months after your last attendance record. Your attendance dates, times and credited hours are kept as part of your academic practicum record. The deletion runs automatically every week.
        </p>
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-900 mb-1">5. Consent</h4>
        <p>You are asked to agree to this notice when you register. We record the date and the notice version you agreed to. You may withdraw consent by contacting the Data Protection Officer; note that attendance cannot be logged without a selfie and GPS.</p>
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-900 mb-1">6. Service Providers</h4>
        <p>Data is processed by Supabase (database and storage), Vercel (web hosting), Sentry (error monitoring) and an email provider (notifications), under their data-processing terms.</p>
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-900 mb-1">7. Your Rights and the Data Protection Officer</h4>
        <p>
          You may ask to access, correct or delete your data, object to its processing, or file a complaint, including to the National Privacy Commission. Contact: <strong>{DPO_NAME}</strong> ({DPO_TITLE}) at <span className="font-mono text-slate-800">{DPO_EMAIL}</span>. General support: <span className="font-mono text-slate-800">{SUPPORT_EMAIL}</span>. Personal data breaches are reported to affected students and the National Privacy Commission within 72 hours of discovery.
        </p>
      </div>
    </>
  );
}
