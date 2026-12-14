import { SiteConfig } from '../types/models';

interface FooterProps {
  siteConfig: SiteConfig;
  onNavigate: (path: string) => void;
}

export function Footer({ siteConfig, onNavigate }: FooterProps) {
  const link = (path: string, label: string) => (
    <a
      href={path}
      onClick={(e) => {
        e.preventDefault();
        onNavigate(path);
      }}
      className="text-xs sm:text-sm text-slate-400 hover:text-white transition-colors whitespace-nowrap"
    >
      {label}
    </a>
  );

  return (
    <footer className="border-t border-white/[0.08] bg-[#05070C]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-white/[0.07]">
          <div className="md:col-span-5">
            <div className="font-display text-lg font-bold tracking-tight text-white">
              LT APPS
            </div>
            <p className="mt-2 text-xs text-blue-400 font-medium">
              Your Apps. Your Ecosystem.
            </p>
            <p className="mt-3 text-sm text-slate-400 leading-relaxed max-w-sm">
              {siteConfig.footerText ||
                'Independent Android Application Studio & Official Publishing Platform.'}
            </p>
          </div>

          <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-6">
            <div>
              <div className="text-xs font-semibold text-slate-200 mb-3">
                Platform
              </div>
              <div className="flex flex-col gap-2.5">
                {link('/', 'Home')}
                {link('/apps', 'Apps Directory')}
                {link('/about', 'About LT APPS')}
                {link('/contact', 'Contact Studio')}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-200 mb-3">
                Legal & Trust
              </div>
              <div className="flex flex-col gap-2.5">
                {link('/privacy', 'Privacy Policy')}
                {link('/terms', 'Terms of Service')}
                {link('/admin', 'Owner Console')}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-200 mb-3">
                Direct Contact
              </div>
              <div className="flex flex-col gap-2.5">
                <a
                  href={`mailto:${siteConfig.contactEmail}`}
                  className="text-xs sm:text-sm text-slate-400 hover:text-white transition-colors break-all"
                >
                  {siteConfig.contactEmail}
                </a>
                {siteConfig.githubUrl && (
                  <a
                    href={siteConfig.githubUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs sm:text-sm text-slate-400 hover:text-white transition-colors"
                  >
                    GitHub
                  </a>
                )}
                {siteConfig.xUrl && (
                  <a
                    href={siteConfig.xUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs sm:text-sm text-slate-400 hover:text-white transition-colors"
                  >
                    X / Updates
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} LT APPS. All rights reserved.</span>
          <span>Official Android APK Publishing Platform</span>
        </div>
      </div>
    </footer>
  );
}
