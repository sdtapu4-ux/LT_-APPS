import { useEffect } from 'react';

interface SeoOptions {
  title: string;
  description: string;
  canonicalPath?: string;
  jsonLd?: Record<string, unknown> | null;
}

function setMetaTag(selector: string, attrName: string, attrValue: string, content: string) {
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function useSeoMetadata({
  title,
  description,
  canonicalPath,
  jsonLd,
}: SeoOptions) {
  useEffect(() => {
    document.title = title;

    setMetaTag('meta[name="description"]', 'name', 'description', description);
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
    setMetaTag(
      'meta[property="og:description"]',
      'property',
      'og:description',
      description
    );
    setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', title);
    setMetaTag(
      'meta[name="twitter:description"]',
      'name',
      'twitter:description',
      description
    );

    const canonicalHref =
      window.location.origin + (canonicalPath || window.location.pathname);
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalHref);

    let canonicalLink = document.head.querySelector(
      'link[rel="canonical"]'
    ) as HTMLLinkElement | null;
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalHref);

    const existingScript = document.head.querySelector(
      'script[data-lt-jsonld="true"]'
    );
    if (existingScript) {
      existingScript.remove();
    }

    if (jsonLd) {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-lt-jsonld', 'true');
      script.textContent = JSON.stringify(jsonLd);
      document.head.appendChild(script);
    }
  }, [title, description, canonicalPath, jsonLd]);
}
