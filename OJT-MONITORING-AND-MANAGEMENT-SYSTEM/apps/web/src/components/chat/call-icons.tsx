// Small inline icons for the Video Call screens (the portal has no icon library). 24px grid, 2px stroke.
type P = { className?: string };
const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
export const MicIcon = ({ className }: P) => <svg {...base} className={className}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
export const MicOffIcon = ({ className }: P) => <svg {...base} className={className}><path d="M3 3l18 18M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.2 5.6M19 11a7 7 0 0 1-.6 2.8M12 18v3" /></svg>;
export const VideoIcon = ({ className }: P) => <svg {...base} className={className}><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3" /></svg>;
export const VideoOffIcon = ({ className }: P) => <svg {...base} className={className}><path d="M3 3l18 18M10.6 6H14a2 2 0 0 1 2 2v3.4M16 14v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2M16 10.5l5-3.5v10l-3-2" /></svg>;
export const HangUpIcon = ({ className }: P) => <svg {...base} className={className}><path d="M3 15c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.2a11 11 0 0 0-7 0V16l-3 1.5z" /></svg>;
export const ExpandIcon = ({ className }: P) => <svg {...base} className={className}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>;
export const ShrinkIcon = ({ className }: P) => <svg {...base} className={className}><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>;
export const LockIcon = ({ className }: P) => <svg {...base} className={className}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
export const CalendarIcon = ({ className }: P) => <svg {...base} className={className}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
export const SignalIcon = ({ level, className }: { level: 1 | 2 | 3; className?: string }) => (
  <svg {...base} className={className} strokeWidth={2.5}><path d="M5 19v-3" opacity={1} /><path d="M12 19v-8" opacity={level >= 2 ? 1 : 0.3} /><path d="M19 19V5" opacity={level >= 3 ? 1 : 0.3} /></svg>
);
