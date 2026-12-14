import { ArrowRight, Cpu, Layers, ShieldCheck, Smartphone } from 'lucide-react';
import { StudioMedia } from '../components/StudioMedia';
import { useSeoMetadata } from '../lib/seo';
import { SiteConfig } from '../types/models';

interface AboutPageProps {
  siteConfig: SiteConfig;
  onNavigate: (path: string) => void;
}

export function AboutPage({ siteConfig, onNavigate }: AboutPageProps) {
  useSeoMetadata({
    title: 'About — LT APPS',
    description:
      'Learn about LT APPS, an independent Android application studio focused on minimal design, reliability, and direct publishing.',
    canonicalPath: '/about',
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 space-y-14">
      {/* Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-4">
          <p className="text-xs font-medium text-blue-400">
            Independent Android Studio
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-white leading-[1.1] [text-wrap:balance]">
            Building focused software for the Android ecosystem.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-2xl">
            LT APPS is an independent application development studio and official distribution hub. Every application published here is engineered, signed, and released directly by the studio.
          </p>
        </div>

        <div className="lg:col-span-5 glass-panel rounded-2xl p-2 overflow-hidden">
          <StudioMedia
            imageKey="studio"
            alt="LT APPS engineering environment"
            className="w-full aspect-[16/10] object-cover rounded-xl"
          />
        </div>
      </div>

      {/* Vision, Mission, Philosophy */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-panel rounded-2xl p-7 space-y-3">
          <div className="text-xs font-medium text-blue-400">01. Vision</div>
          <h2 className="font-display text-xl font-semibold text-white">
            Studio Vision
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {siteConfig.aboutVision}
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-7 space-y-3">
          <div className="text-xs font-medium text-blue-400">02. Mission</div>
          <h2 className="font-display text-xl font-semibold text-white">
            Direct Publishing
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {siteConfig.aboutMission}
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-7 space-y-3">
          <div className="text-xs font-medium text-blue-400">03. Craft</div>
          <h2 className="font-display text-xl font-semibold text-white">
            Development Philosophy
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {siteConfig.aboutPhilosophy}
          </p>
        </div>
      </div>

      {/* Ecosystem & Technology Focus */}
      <div className="glass-panel rounded-2xl p-8 sm:p-10 space-y-8">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl font-bold text-white">
            Application Ecosystem & Technology Focus
          </h2>
          <p className="mt-2 text-sm sm:text-base text-slate-300 leading-relaxed">
            LT APPS designs utility, productivity, and assistant applications built around predictable behavior, clear permission disclosures, and responsive performance across Android hardware tiers.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: <Smartphone className="w-5 h-5 text-blue-400" />,
              title: 'Broad Android Support',
              text: 'Tested for fluid operation on both compact budget devices and flagship displays.',
            },
            {
              icon: <ShieldCheck className="w-5 h-5 text-emerald-400" />,
              title: 'Verified Releases',
              text: 'Official APK artifacts paired with server-computed SHA-256 checksums.',
            },
            {
              icon: <Cpu className="w-5 h-5 text-blue-400" />,
              title: 'Lean Footprint',
              text: 'Minimal background overhead, fast cold starts, and dark-first interfaces.',
            },
            {
              icon: <Layers className="w-5 h-5 text-blue-400" />,
              title: 'Long-Term Updates',
              text: 'Documented version histories and transparent release notes for every update.',
            },
          ].map((item) => (
            <div key={item.title} className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.07]">
              <div className="mb-3">{item.icon}</div>
              <h3 className="font-display text-sm font-semibold text-white">
                {item.title}
              </h3>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                {item.text}
              </p>
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-slate-300">
            Future Vision: Expanding the LT APPS suite with synchronized cloud companions and developer-grade mobile tools.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/apps')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
          >
            Explore Apps
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
