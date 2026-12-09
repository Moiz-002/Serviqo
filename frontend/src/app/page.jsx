'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Handshake,
  Languages,
  MapPin,
  MessageSquareText,
  Mic,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Tag,
  Volume2,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import * as api from '@/lib/api';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';
import SiteHeader, { postJobHref } from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import Button from '@/components/ui/Button';
import Chip, { fieldClass } from '@/components/ui/Chip';
import ListenButton from '@/components/a11y/ListenButton';
import { CategoryBadge, CategoryIcon, getJobCategoryIcon } from '@/config/job-category-icons';
import { CATEGORIES, CITIES } from '@/config/worker-constants';
import { Reveal, Stagger, StaggerItem } from '@/components/motion/Reveal';

const CATEGORY_PHOTOS = {
  Electrical: '/electrician_image.png',
  Plumbing: '/plumbing_image.png',
  Carpentry: '/carpenting_image.png',
  Cleaning: '/home_cleaning.png',
  'Appliance Repair': '/application_repair.png',
  'AC & HVAC': '/ac_repair.png',
};

// ---------------------------------------------------------------------------
// HERO
// ---------------------------------------------------------------------------
function PathCard({ icon: Icon, title, body, cta, href, variant }) {
  return (
    <div className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6">
      <div className="flex flex-1 items-start gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-800">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
        <div>
          <h2 className="t-heading-md">{title}</h2>
          <p className="t-body-sm mt-1 text-neutral-600 sm:text-base">{body}</p>
        </div>
      </div>
      <Button href={href} variant={variant} full className="mt-5" icon={ArrowRight}>
        {cta}
      </Button>
    </div>
  );
}

function HeroPreview() {
  const { t, tCategory, tCity } = useLanguage();
  return (
    <div className="animate-in zoom-in-95 relative hidden lg:block" style={{ animationDelay: '120ms' }} aria-hidden="true">
      <div className="relative h-[500px] overflow-hidden rounded-2xl xl:h-[540px]">
        <Image
          src="/plumbing_image.png"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 45vw, 1px"
          className="object-cover"
        />
      </div>
      <div className="animate-in slide-in-from-bottom-4 absolute inset-x-6 bottom-0 translate-y-1/3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-[0_18px_40px_-20px_rgba(8,55,42,0.4)] xl:inset-x-10" style={{ animationDelay: '320ms' }}>
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 font-bold text-green-800">
            <Wrench className="h-4 w-4" /> {tCategory('Plumbing')}
          </span>
          <span className="inline-flex items-center gap-2 font-bold text-green-700">
            <span className="h-2.5 w-2.5 rounded-full bg-green-500" />
            {t('status.accepting')}
          </span>
        </div>
        <p className="t-heading-sm mt-3">{t('landing.hero.sampleJob')}</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-neutral-600">
          <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" />{tCity('Rawalpindi')}</span>
          <span className="inline-flex items-center gap-1 font-latin"><Tag className="h-4 w-4" />Rs 2,000 – 3,500</span>
        </p>
      </div>
    </div>
  );
}

function Hero({ user }) {
  const { t } = useLanguage();
  return (
    <section className="bg-green-50">
      <div className="container-rr grid grid-cols-1 items-start gap-10 pb-16 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.94fr)] lg:gap-14 lg:pb-28 lg:pt-12 xl:gap-20">
        <div>
          <p className="animate-in slide-in-from-bottom-2 inline-flex items-center gap-2 font-bold text-green-800">
            <MapPin className="h-5 w-5" aria-hidden="true" /> {t('landing.hero.eyebrow')}
          </p>
          <h1 className="animate-in slide-in-from-bottom-4 t-display mt-3" style={{ animationDelay: '60ms' }}>
            <span className="block text-text">{t('landing.hero.line1')}</span>
            <span className="block text-green-800">{t('landing.hero.line2')}</span>
          </h1>
          <p className="animate-in slide-in-from-bottom-4 t-body-lg mt-4 max-w-[640px] text-neutral-600" style={{ animationDelay: '120ms' }}>{t('landing.hero.body')}</p>

          <div className="animate-in slide-in-from-bottom-4 mt-8 grid max-w-[760px] gap-4 sm:grid-cols-2" style={{ animationDelay: '180ms' }}>
            <PathCard
              icon={ClipboardList}
              title={t('landing.hero.hireTitle')}
              body={t('landing.hero.hireBody')}
              cta={t('landing.hero.hireCta')}
              href={postJobHref(user)}
              variant="primary"
            />
            <PathCard
              icon={Briefcase}
              title={t('landing.hero.workTitle')}
              body={t('landing.hero.workBody')}
              cta={t('landing.hero.workCta')}
              href="/jobs"
              variant="leaf"
            />
          </div>

          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 font-bold text-green-800">
            {['free', 'verified', 'urdu'].map((key) => (
              <li key={key} className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> {t(`landing.trust.${key}`)}
              </li>
            ))}
          </ul>
        </div>
        <HeroPreview />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// TRUST
// ---------------------------------------------------------------------------
function TrustStrip() {
  const { t } = useLanguage();
  const items = [
    { key: 'free', Icon: Wallet },
    { key: 'verified', Icon: ShieldCheck },
    { key: 'fair', Icon: Tag },
    { key: 'urdu', Icon: Languages },
  ];
  return (
    <section className="container-rr pt-12 lg:pt-24">
      <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
        {items.map(({ key, Icon }) => (
          <StaggerItem key={key} className="flex items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-green-50 text-green-800">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="t-label">{t(`landing.trust.${key}`)}</p>
              <p className="t-body-sm mt-0.5 text-neutral-600">{t(`landing.trust.${key}Body`)}</p>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  );
}

// ---------------------------------------------------------------------------
// SERVICES
// ---------------------------------------------------------------------------
function Services({ user }) {
  const { t, tCategory } = useLanguage();
  const base = postJobHref(user);
  return (
    <section id="services" className="container-rr scroll-mt-28 pt-12 lg:pt-20" aria-labelledby="services-h">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h2 id="services-h" className="t-heading-xl">{t('landing.services.title')}</h2>
          <p className="mt-2 text-lg text-neutral-600">{t('landing.services.body')}</p>
        </div>
        <Link href="/jobs" className="inline-flex min-h-11 items-center gap-1 font-bold text-green-800 hover:underline">
          {t('nav.browseJobs')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <Stagger className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:gap-4">
        {CATEGORIES.map((category) => {
          return (
            <StaggerItem key={category.id}>
              <Link
                href={base}
                aria-label={t('landing.services.cta', { service: tCategory(category.name) })}
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-1 hover:border-green-300 hover:shadow-[0_16px_32px_-18px_rgba(8,55,42,0.45)] motion-reduce:hover:translate-y-0"
              >
                <span className="relative block aspect-[4/3] overflow-hidden bg-neutral-75">
                  <Image
                    src={CATEGORY_PHOTOS[category.name]}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 16vw, (min-width: 640px) 33vw, 50vw"
                    className="object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </span>
                <span className="flex flex-1 flex-col gap-1 p-4">
                  <span className="flex items-center gap-2.5 font-bold sm:text-lg">
                    <CategoryBadge category={category.name} size="sm" />
                    {tCategory(category.name)}
                  </span>
                  <span className="t-body-sm text-neutral-600">{t(`categories.desc.${category.name}`)}</span>
                </span>
              </Link>
            </StaggerItem>
          );
        })}
      </Stagger>
    </section>
  );
}

// ---------------------------------------------------------------------------
// HOW IT WORKS (customers)
// ---------------------------------------------------------------------------
function HowItWorks() {
  const { t } = useLanguage();
  const steps = t('landing.customers.steps');
  const icons = [ClipboardList, Tag, Handshake];
  return (
    <section id="how" className="container-rr scroll-mt-28 pt-12 lg:pt-20" aria-labelledby="how-h">
      <p className="font-bold text-green-800">{t('landing.customers.eyebrow')}</p>
      <h2 id="how-h" className="t-heading-xl mt-1">{t('landing.customers.title')}</h2>
      <Stagger as="ol" stagger={0.1} className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-5">
        {steps.map((step, index) => {
          const Icon = icons[index];
          return (
            <StaggerItem key={step.title} className="relative flex items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-5 lg:min-h-[230px] lg:flex-col lg:items-start lg:gap-10 lg:p-7">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-800 lg:h-16 lg:w-16">
                <Icon className="h-6 w-6" aria-hidden="true" />
              </span>
              <span aria-hidden="true" className="font-latin absolute end-6 top-5 hidden text-[2.75rem] font-bold leading-none text-green-200 lg:block">{index + 1}</span>
              <div>
                <h3 className="t-heading-sm lg:text-2xl">
                  <span className="font-latin lg:hidden">{index + 1}. </span>{step.title}
                </h3>
                <p className="t-body-sm mt-1 text-neutral-600 lg:mt-2 lg:text-base">{step.body}</p>
              </div>
            </StaggerItem>
          );
        })}
      </Stagger>
    </section>
  );
}

// ---------------------------------------------------------------------------
// FOR WORKERS
// ---------------------------------------------------------------------------
function WorkSearch() {
  const { t, tCategory, tCity } = useLanguage();
  const router = useRouter();
  const [city, setCity] = useState('');
  const [category, setCategory] = useState('');

  const submit = (event) => {
    event.preventDefault();
    const params = new URLSearchParams();
    if (city) params.set('city', city);
    if (category) params.set('category', category);
    const query = params.toString();
    router.push(`/jobs${query ? `?${query}` : ''}`);
  };

  return (
    <form onSubmit={submit} className="h-fit rounded-2xl border border-neutral-200 bg-white p-5 sm:p-8">
      <h3 className="t-heading-md flex items-center gap-3">
        <Search className="h-6 w-6 text-green-800" aria-hidden="true" /> {t('landing.workers.searchTitle')}
      </h3>
      <label htmlFor="work-city" className="t-label mt-6 block">{t('landing.workers.searchCity')}</label>
      <select id="work-city" value={city} onChange={(e) => setCity(e.target.value)} className={`${fieldClass} mt-2`}>
        <option value="">{t('landing.workers.anyCity')}</option>
        {CITIES.map((item) => <option key={item} value={item}>{tCity(item)}</option>)}
      </select>
      <fieldset className="mt-6">
        <legend className="t-label">{t('landing.workers.searchService')}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {CATEGORIES.map((item) => (
            <Chip
              key={item.id}
              selected={category === item.name}
              icon={getJobCategoryIcon(item.name)}
              onClick={() => setCategory(category === item.name ? '' : item.name)}
            >
              {tCategory(item.name)}
            </Chip>
          ))}
        </div>
      </fieldset>
      <Button type="submit" full className="mt-6" icon={Search}>{t('landing.workers.searchCta')}</Button>
    </form>
  );
}

function ForWorkers() {
  const { t } = useLanguage();
  const steps = t('landing.workers.steps');
  const stepIcons = [Phone, BadgeCheck, Send];
  const features = [
    { key: 'listen', Icon: Volume2 },
    { key: 'voice', Icon: Mic },
    { key: 'free', Icon: Wallet },
    { key: 'near', Icon: MapPin },
  ];
  return (
    <Reveal as="section" id="for-workers" className="container-rr scroll-mt-28 pt-12 lg:pt-20" aria-labelledby="workers-h">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14">
        <div>
          <p className="font-bold text-green-800">{t('landing.workers.eyebrow')}</p>
          <h2 id="workers-h" className="t-heading-xl mt-1 text-[1.875rem] sm:text-[2.5rem]">{t('landing.workers.title')}</h2>
          <p className="t-body-lg mt-3 max-w-[640px] text-neutral-600">{t('landing.workers.body')}</p>

          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {features.map(({ key, Icon }) => (
              <li key={key} className="flex min-h-[72px] items-center gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-800">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="font-bold">{t(`landing.workers.features.${key}`)}</span>
              </li>
            ))}
          </ul>

          <ol className="mt-8 space-y-4">
            {steps.map((step, index) => {
              const Icon = stepIcons[index];
              return (
                <li key={step.title} className="flex items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-800 text-white">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="t-heading-sm"><span className="font-latin">{index + 1}.</span> {step.title}</h3>
                    <p className="mt-1 text-neutral-600">{step.body}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button href="/signup?role=worker" variant="leaf">{t('landing.workers.cta')}</Button>
            <Button href="/jobs" variant="secondary">{t('landing.workers.secondary')}</Button>
          </div>
        </div>
        <WorkSearch />
      </div>
    </Reveal>
  );
}

// ---------------------------------------------------------------------------
// LATEST JOBS
// ---------------------------------------------------------------------------
function LatestJobs() {
  const { t, tCategory, tCity, tBudget } = useLanguage();
  const [jobs, setJobs] = useState([]);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false;
    api.getPublicJobs('limit=3&status=open')
      .then((data) => { if (!cancelled) { setJobs(data.jobs || []); setStatus('ready'); } })
      .catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; };
  }, []);

  return (
    <Reveal as="section" className="container-rr pt-12 lg:pt-20" aria-labelledby="jobs-h">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <p className="font-bold text-green-800">{t('landing.jobs.eyebrow')}</p>
          <h2 id="jobs-h" className="t-heading-xl mt-1">{t('landing.jobs.title')}</h2>
          <p className="mt-2 text-lg text-neutral-600">{t('landing.jobs.body')}</p>
        </div>
        <Link href="/jobs" className="inline-flex min-h-11 items-center gap-1 font-bold text-green-800 hover:underline">
          {t('landing.jobs.all')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {status === 'loading' ? (
        <div className="mt-6 grid gap-4 lg:grid-cols-3" aria-busy="true" aria-label={t('common.loading')}>
          {[0, 1, 2].map((i) => <div key={i} className="rr-skeleton h-64 rounded-2xl" />)}
        </div>
      ) : status === 'error' ? (
        <p role="alert" className="mt-6 rounded-2xl border border-neutral-200 bg-white p-6 text-neutral-600">{t('landing.jobs.error')}</p>
      ) : jobs.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-neutral-200 bg-white p-8 text-center">
          <p className="t-heading-sm">{t('landing.jobs.empty')}</p>
          <p className="mt-1 text-neutral-600">{t('landing.jobs.emptyBody')}</p>
        </div>
      ) : (
        <ul className="mt-6 grid gap-4 lg:grid-cols-3">
          {jobs.map((job) => {
            const spoken = [job.title, job.description].filter(Boolean).join('. ');
            return (
              <li key={job._id} className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 font-bold text-green-800">
                    <CategoryIcon category={job.category} className="h-4 w-4" aria-hidden="true" /> {tCategory(job.category)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-neutral-600">
                    <MapPin className="h-4 w-4" aria-hidden="true" /> {tCity(job.location?.city)}
                  </span>
                </div>
                <AutoText as="h3" className="t-heading-sm mt-4" text={job.title} />
                <AutoText as="p" className="mt-2 line-clamp-3 flex-1 text-neutral-600" text={job.description} />
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4">
                  <span className="font-bold">{tBudget(job.budgetRange)}</span>
                  <div className="flex items-center gap-2">
                    <ListenButton text={spoken} size="sm" />
                    <Link href={`/jobs/${job._id}`} className="inline-flex h-10 items-center gap-1 rounded-full px-3 font-bold text-green-800 hover:bg-green-50">
                      {t('common.viewJob')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Reveal>
  );
}

// ---------------------------------------------------------------------------
// FAQ + CTA
// ---------------------------------------------------------------------------
function Faq() {
  const { t } = useLanguage();
  const items = t('landing.faq.items');
  return (
    <Reveal as="section" className="container-rr pt-12 lg:pt-20" aria-labelledby="faq-h">
      <div className="max-w-[960px]">
        <h2 id="faq-h" className="t-heading-xl flex items-center gap-3">
          <MessageSquareText className="h-7 w-7 text-green-800" aria-hidden="true" /> {t('landing.faq.title')}
        </h2>
        <div className="mt-6 space-y-3">
          {items.map((item) => (
            <details key={item.q} className="group rounded-2xl border border-neutral-200 bg-white open:border-green-500">
              <summary className="flex min-h-16 list-none items-center justify-between gap-4 px-5 py-4 text-lg font-bold [&::-webkit-details-marker]:hidden">
                {item.q}
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-50 text-xl leading-none text-green-800 transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="px-5 pb-5 text-neutral-600">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </Reveal>
  );
}

function CtaBand() {
  const { t } = useLanguage();
  return (
    <Reveal as="section" className="container-rr py-12 lg:py-20" aria-labelledby="cta-h">
      <div className="rounded-2xl bg-green-800 p-7 sm:p-10 lg:flex lg:items-center lg:justify-between lg:gap-10 lg:px-16 lg:py-14">
        <div>
          <h2 id="cta-h" className="t-heading-xl !text-[2rem] text-white lg:!text-[2.75rem]">{t('landing.cta.title')}</h2>
          <p className="t-body-lg mt-1 text-green-200">{t('landing.cta.body')}</p>
        </div>
        <Button href="/signup?role=worker" variant="leaf" icon={Briefcase} className="mt-6 w-full lg:mt-0 lg:w-auto lg:min-w-[320px] lg:!h-[72px] lg:text-lg">
          {t('landing.cta.button')}
        </Button>
      </div>
    </Reveal>
  );
}

// ---------------------------------------------------------------------------
// LANGUAGE OFFER — shown to visitors who have not picked a language yet
// ---------------------------------------------------------------------------
const noopSubscribe = () => () => {};
function readOfferEligible() {
  const chosen = document.cookie.split('; ').some((c) => c.startsWith('serviqo_lang='));
  let dismissed = false;
  try { dismissed = localStorage.getItem('serviqo_lang_offer') === '1'; } catch { /* storage unavailable */ }
  return !chosen && !dismissed;
}

function LanguageOffer() {
  const { t, setLocale, locale } = useLanguage();
  const [closed, setClosed] = useState(false);
  // Hidden on the server; on the client, shown until a language is chosen or the offer dismissed.
  const eligible = useSyncExternalStore(noopSubscribe, readOfferEligible, () => false);

  if (!eligible || closed) return null;
  const close = () => {
    try { localStorage.setItem('serviqo_lang_offer', '1'); } catch { /* storage unavailable */ }
    setClosed(true);
  };
  const target = locale === 'ur' ? 'en' : 'ur';

  return (
    <div className="bg-green-900 text-white">
      <div className="container-rr flex flex-wrap items-center justify-center gap-x-4 gap-y-1 py-2 text-sm">
        <span className="font-semibold">{t('lang.offer')}</span>
        <button
          type="button"
          lang={target}
          onClick={() => { setLocale(target); close(); }}
          className={`min-h-9 font-bold text-green-300 underline-offset-4 hover:underline ${target === 'ur' ? 'urdu text-base' : ''}`}
        >
          {t('lang.offerAction')}
        </button>
        <button type="button" onClick={close} aria-label={t('lang.dismiss')} className="ms-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-green-200 hover:bg-green-800 sm:ms-2">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PAGE
// ---------------------------------------------------------------------------
export default function LandingPage() {
  const [user, setUser] = useState(null);

  return (
    <>
      <LanguageOffer />
      <SiteHeader onUserChange={setUser} />
      <main id="main-content" className="flex-1">
        <Hero user={user} />
        <TrustStrip />
        <Services user={user} />
        <HowItWorks />
        <ForWorkers />
        <LatestJobs />
        <Faq />
        <CtaBand />
      </main>
      <SiteFooter />
    </>
  );
}
