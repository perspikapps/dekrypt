import alaudidaBird from './assets/alaudida-bird-mark.png';
import logoMark from './assets/logo-mark.svg';

export const REPOSITORY = 'https://github.com/perspikapps/dekrypt';
const SITE = 'https://perspikapps.fr';

const COLUMNS = [
  {
    title: 'deKrypt',
    links: [
      ['Source code on GitHub', REPOSITORY],
      ['Report a problem', `${REPOSITORY}/issues`],
    ],
  },
  {
    title: 'Perspikapps',
    links: [
      ['Platforms', `${SITE}/#platforms`],
      ['Open Source', `${SITE}/#open-source`],
      ['About', `${SITE}/#about`],
      ['Contact', `${SITE}/#contact`],
    ],
  },
];

const LEGAL = [
  ['Mentions légales', `${SITE}/mentions-legales`],
  ['Confidentialité', `${SITE}/politique-de-confidentialite`],
];

// New tab: leaving this page wipes it.
function Link({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-white hover:underline">
      {children}
    </a>
  );
}

/** The footer of perspikapps.fr, without its unfinished links and the icons it loads from another server. */
export function SiteFooter() {
  return (
    <footer className="bg-[#142f49] text-sm text-white/85 [&_:focus-visible]:outline-white">
      <div className="mx-auto max-w-3xl px-4 pt-12 pb-8">
        <div className="grid gap-10 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <img src={logoMark} alt="Perspikapps" className="mb-3 h-10" />
            <p className="max-w-[280px] text-white/70">Pragmatic solutions for platforms and the teams that ship them.</p>
          </div>
          {COLUMNS.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <p className="mb-3 text-xs font-semibold tracking-[0.08em] text-white/70 uppercase">{title}</p>
              <ul className="space-y-2.5">
                {links.map(([label, href]) => (
                  <li key={label}>
                    <Link href={href}>{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t border-white/15 pt-5 text-xs text-white/70">
          <a href="https://alaudida.fr" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 hover:text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-l-md border-r-[3px] border-white/85 bg-[#0e2033]">
              <img src={alaudidaBird} alt="" className="h-[18px]" />
            </span>
            an Alaudida project
          </a>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {LEGAL.map(([label, href]) => (
              <Link key={label} href={href}>
                {label}
              </Link>
            ))}
            <span>© {new Date().getFullYear()} Perspikapps</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
