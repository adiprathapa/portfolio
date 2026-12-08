import { useEffect } from 'react'
import { motion, useReducedMotion, type Variants } from 'framer-motion'
import { ArrowIcon, GithubIcon, MailIcon } from '../components/ui/icons'
import { SITE } from '../data/site'
import { posthog } from '../lib/analytics'
import { CARD_BORDER, CARD_RADIUS, COLOR, PRIMARY, SHADOW, TEXT } from '../lib/theme'

const EASE = [0.22, 1, 0.36, 1] as const

const rise: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
}

const HELPS_FUND = [
  {
    title: 'Open source & side projects',
    detail: 'Hosting, domains, and API credits for live demos and benchmarks like AE-Bench, Hexmend, and Helicity.',
  },
  {
    title: 'ML experiments & evals',
    detail: 'Compute and model evaluation runs for independent research and tooling.',
  },
  {
    title: 'Late-night builds',
    detail: 'Actual coffee (or matcha) while shipping new experiments at Cornell.',
  },
] as const

export function SupportPage() {
  const reduceMotion = useReducedMotion()
  const initial = reduceMotion ? false : 'hidden'

  useEffect(() => {
    posthog?.capture('support_page_viewed')
  }, [])

  return (
    <div className="mx-auto max-w-7xl px-6">
      <nav aria-label="Breadcrumb" className="text-sm font-medium" style={{ color: COLOR.body }}>
        <a href="/" className="transition-colors hover:text-primary">
          &larr; Home
        </a>
      </nav>

      <motion.header
        className="mt-10 max-w-3xl lg:mt-16"
        variants={rise}
        initial={initial}
        animate="visible"
      >
        <h1 className="gradient-text font-normal" style={{ fontSize: TEXT.h1, lineHeight: 1.1 }}>
          Support my work
        </h1>
        <p className="mt-4 leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.body }}>
          Everything I build, write up, and open source is free to use. If a project, benchmark, or PR saved you time
          and you want to help keep them running, you can buy me a coffee.
        </p>
      </motion.header>

      <motion.div
        className="mt-10 grid grid-cols-1 gap-6 lg:mt-12 lg:grid-cols-12 lg:gap-8"
        variants={rise}
        initial={initial}
        animate="visible"
      >
        <section
          aria-labelledby="bmc-heading"
          className="flex flex-col justify-between p-7 sm:p-9 lg:col-span-7"
          style={{
            backgroundColor: COLOR.white,
            borderRadius: CARD_RADIUS,
            border: CARD_BORDER,
            boxShadow: SHADOW.card,
          }}
        >
          <div>
            <span
              className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium uppercase tracking-wider"
              style={{ backgroundColor: PRIMARY.a10, color: COLOR.primary }}
            >
              Buy Me a Coffee
            </span>
            <h2
              id="bmc-heading"
              className="mt-4 font-heading font-medium text-heading"
              style={{ fontSize: TEXT.h3 }}
            >
              Fuel future open source &amp; side projects
            </h2>

            <ul className="mt-6 space-y-4">
              {HELPS_FUND.map((item) => (
                <li key={item.title} className="flex gap-3">
                  <span
                    aria-hidden
                    className="mt-2 h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: COLOR.primary }}
                  />
                  <div>
                    <p className="font-medium text-heading" style={{ fontSize: TEXT.bodySm }}>
                      {item.title}
                    </p>
                    <p className="mt-0.5 leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.bodySm }}>
                      {item.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              href={SITE.buyMeACoffee}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => posthog?.capture('support_bmc_clicked')}
              className="group inline-flex items-center gap-2 rounded-xl px-5 py-3 font-medium transition-colors"
              style={{ backgroundColor: COLOR.primary, color: COLOR.white, boxShadow: SHADOW.button }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#055a84' }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = COLOR.primary }}
            >
              <span>Buy me a coffee</span>
              <ArrowIcon size={16} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <span className="text-sm" style={{ color: COLOR.muted }}>
              buymeacoffee.com/adiprathapa
            </span>
          </div>
        </section>

        <section
          aria-labelledby="other-ways-heading"
          className="flex flex-col justify-between p-7 sm:p-9 lg:col-span-5"
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.6)',
            borderRadius: CARD_RADIUS,
            border: `1px solid ${PRIMARY.a15}`,
          }}
        >
          <div>
            <h2
              id="other-ways-heading"
              className="font-heading font-medium text-heading"
              style={{ fontSize: TEXT.h3 }}
            >
              Other ways to support
            </h2>
            <p className="mt-3 leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.bodySm }}>
              No need to spend anything. Starring a repository, opening an issue, or sharing a project with someone who
              would find it useful helps just as much.
            </p>
          </div>

          <div className="mt-8 flex flex-col gap-3">
            <a
              href={SITE.github}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-between rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-[rgba(6,113,164,0.08)]"
              style={{ color: COLOR.primary, border: `1.5px solid ${PRIMARY.a25}` }}
            >
              <span className="inline-flex items-center gap-2.5">
                <GithubIcon size={17} />
                Star a project on GitHub
              </span>
              <ArrowIcon size={14} />
            </a>

            <a
              href={SITE.calendar}
              className="inline-flex items-center justify-between rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-[rgba(6,113,164,0.08)]"
              style={{ color: COLOR.primary, border: `1.5px solid ${PRIMARY.a25}` }}
            >
              <span className="inline-flex items-center gap-2.5">
                <MailIcon size={17} />
                Book a quick chat
              </span>
              <ArrowIcon size={14} />
            </a>
          </div>
        </section>
      </motion.div>
    </div>
  )
}
