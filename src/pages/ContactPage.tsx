import React, { useState } from 'react';
import { CheckCircle2, Mail, Send, ShieldCheck } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSeoMetadata } from '../lib/seo';
import {
  createDocId,
  EMAIL_REGEX,
  SiteConfig,
  VALIDATION_LIMITS,
} from '../types/models';

interface ContactPageProps {
  siteConfig: SiteConfig;
}

export function ContactPage({ siteConfig }: ContactPageProps) {
  useSeoMetadata({
    title: 'Contact — LT APPS',
    description:
      'Send feedback, support requests, or studio inquiries directly to LT APPS.',
    canonicalPath: '/contact',
  });

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [lastSubmitAt, setLastSubmitAt] = useState<number>(0);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitted(false);

    // Silent honeypot spam trap
    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      return;
    }

    // Cooldown spam protection (15 seconds)
    if (Date.now() - lastSubmitAt < 15000) {
      setError('Please wait a few seconds before sending another inquiry.');
      return;
    }

    const tName = name.trim();
    const tEmail = email.trim();
    const tSubject = subject.trim();
    const tMessage = message.trim();

    if (
      tName.length < VALIDATION_LIMITS.inquiry.nameMin ||
      tName.length > VALIDATION_LIMITS.inquiry.nameMax
    ) {
      setError(
        `Please enter your name (${VALIDATION_LIMITS.inquiry.nameMin}–${VALIDATION_LIMITS.inquiry.nameMax} characters).`
      );
      return;
    }

    if (
      !EMAIL_REGEX.test(tEmail) ||
      tEmail.length > VALIDATION_LIMITS.inquiry.emailMax
    ) {
      setError('Please provide a valid email address.');
      return;
    }

    if (
      tSubject.length < VALIDATION_LIMITS.inquiry.subjectMin ||
      tSubject.length > VALIDATION_LIMITS.inquiry.subjectMax
    ) {
      setError(
        `Please include a brief subject (${VALIDATION_LIMITS.inquiry.subjectMin}–${VALIDATION_LIMITS.inquiry.subjectMax} characters).`
      );
      return;
    }

    if (
      tMessage.length < VALIDATION_LIMITS.inquiry.messageMin ||
      tMessage.length > VALIDATION_LIMITS.inquiry.messageMax
    ) {
      setError(
        `Message must be between ${VALIDATION_LIMITS.inquiry.messageMin} and ${VALIDATION_LIMITS.inquiry.messageMax} characters.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const id = createDocId('inq');
      await setDoc(doc(db, 'inquiries', id), {
        name: tName,
        email: tEmail,
        subject: tSubject,
        message: tMessage,
        status: 'new',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setLastSubmitAt(Date.now());
      setSubmitted(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch {
      setError(
        'Your message could not be delivered right now. Please try again shortly.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-5 space-y-5">
          <p className="text-xs font-medium text-blue-400">Studio Contact</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            Get in touch with LT APPS
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Have feedback on an Android release, a bug report, or a direct studio question? Submit an inquiry here and it will be routed securely to the LT APPS owner console.
          </p>

          <div className="glass-panel rounded-2xl p-5 space-y-3 text-sm">
            <div className="flex items-center gap-2.5 text-slate-200">
              <Mail className="w-4 h-4 text-blue-400 shrink-0" />
              <a
                href={`mailto:${siteConfig.contactEmail}`}
                className="hover:text-white hover:underline break-all"
              >
                {siteConfig.contactEmail}
              </a>
            </div>
            <div className="flex items-start gap-2.5 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Inquiries are private and accessible only to the verified LT APPS administrator.
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="glass-panel rounded-2xl p-6 sm:p-8 space-y-5"
          >
            {/* Hidden honeypot input */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="contact-website-trap">Website</label>
              <input
                id="contact-website-trap"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            {submitted && (
              <div
                role="status"
                className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-emerald-200 text-sm flex items-start gap-3"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-white">Message Sent</p>
                  <p className="mt-0.5 text-xs sm:text-sm text-emerald-200/90">
                    Your inquiry has been saved securely. We will respond via email if a reply is needed.
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/30 text-red-200 text-sm"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="c-name"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Name
                </label>
                <input
                  id="c-name"
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.inquiry.nameMax}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="w-full px-3.5 py-2.5 text-sm glass-input rounded-xl"
                />
              </div>

              <div>
                <label
                  htmlFor="c-email"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Email
                </label>
                <input
                  id="c-email"
                  type="email"
                  required
                  maxLength={VALIDATION_LIMITS.inquiry.emailMax}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm glass-input rounded-xl"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="c-subject"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Subject
              </label>
              <input
                id="c-subject"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.inquiry.subjectMax}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="App feedback, support question, or general inquiry"
                className="w-full px-3.5 py-2.5 text-sm glass-input rounded-xl"
              />
            </div>

            <div>
              <label
                htmlFor="c-message"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Message
              </label>
              <textarea
                id="c-message"
                rows={5}
                required
                maxLength={VALIDATION_LIMITS.inquiry.messageMax}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share details, device model or Android version if reporting an issue..."
                className="w-full px-3.5 py-2.5 text-sm glass-input rounded-xl"
              />
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Sending...' : 'Send Message'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
