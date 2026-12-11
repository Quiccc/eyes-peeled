import type { ReactNode } from 'react';

/** Line icons for the sidebar, drawn on a 24px grid. Decorative: the label next to them says what they are. */
const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const Icons = {
  dashboard: () => (
    <Svg>
      <rect x="3" y="3" width="7" height="9" rx="2" />
      <rect x="14" y="3" width="7" height="5" rx="2" />
      <rect x="14" y="12" width="7" height="9" rx="2" />
      <rect x="3" y="16" width="7" height="5" rx="2" />
    </Svg>
  ),
  moderation: () => (
    <Svg>
      <path d="M5 21V4" />
      <path d="M5 4h11l-2 4 2 4H5" />
    </Svg>
  ),
  players: () => (
    <Svg>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17.5 14.5c2 .4 3.5 2 4 4.5" />
    </Svg>
  ),
  bugs: () => (
    <Svg>
      <rect x="7" y="8" width="10" height="12" rx="5" />
      <path d="M12 12v8M7 13H3M21 13h-4M7.5 17.5 4 20M16.5 17.5 20 20M8 8 5.5 5M16 8l2.5-3M9.5 8a2.5 2.5 0 0 1 5 0" />
    </Svg>
  ),
  schedule: () => (
    <Svg>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </Svg>
  ),
  words: () => (
    <Svg>
      <path d="M4 19V6a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2Z" />
      <path d="M4 19a2 2 0 0 1 2-2h13M9 8h6" />
    </Svg>
  ),
  stats: () => (
    <Svg>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </Svg>
  ),
  signOut: () => (
    <Svg>
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10" />
    </Svg>
  ),
  menu: () => (
    <Svg>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Svg>
  ),
  back: () => (
    <Svg>
      <path d="M15 5l-7 7 7 7" />
    </Svg>
  ),
};
