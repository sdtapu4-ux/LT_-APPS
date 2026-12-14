import { useSeoMetadata } from '../lib/seo';
import { DEFAULT_SITE_CONFIG, SiteConfig } from '../types/models';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  siteConfig: SiteConfig;
}

export function LegalPage({ mode, siteConfig }: LegalPageProps) {
  const isPrivacy = mode === 'privacy';
  const title = isPrivacy ? 'Privacy Policy' : 'Terms of Service';
  const content = isPrivacy
    ? siteConfig.privacyPolicy || DEFAULT_SITE_CONFIG.privacyPolicy
    : siteConfig.termsOfService || DEFAULT_SITE_CONFIG.termsOfService;

  useSeoMetadata({
    title: `${title} — LT APPS`,
    description: `Read the official ${title} for LT APPS.`,
    canonicalPath: isPrivacy ? '/privacy' : '/terms',
  });

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
      <div className="glass-panel rounded-2xl p-8 sm:p-10 space-y-6">
        <div>
          <p className="text-xs font-medium text-blue-400 mb-2">
            LT APPS Legal & Policy
          </p>
          <h1 className="font-display text-3xl font-bold text-white">{title}</h1>
        </div>

        <div className="border-t border-white/[0.08] pt-6 text-sm sm:text-base text-slate-300 leading-relaxed whitespace-pre-wrap">
          {content}
        </div>
      </div>
    </div>
  );
}
