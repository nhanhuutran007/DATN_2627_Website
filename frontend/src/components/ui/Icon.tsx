export type IconName =
  | "alert"
  | "arrow-right"
  | "bell"
  | "book"
  | "chart"
  | "check"
  | "clipboard-check"
  | "chevron-down"
  | "chevron-left"
  | "clock"
  | "copy"
  | "cpu"
  | "database"
  | "document"
  | "eye"
  | "eye-off"
  | "flag"
  | "grid"
  | "heart"
  | "image"
  | "leaf"
  | "location"
  | "logout"
  | "mail"
  | "menu"
  | "message"
  | "palette"
  | "phone"
  | "play"
  | "video"
  | "receipt"
  | "scale"
  | "rocket"
  | "search"
  | "settings"
  | "send"
  | "share"
  | "shield"
  | "sparkles"
  | "sprout"
  | "tag"
  | "user"
  | "users"
  | "wallet"
  | "basket"
  | "candle"
  | "child"
  | "compass"
  | "droplet"
  | "elderly"
  | "film"
  | "football"
  | "hand-heart"
  | "home"
  | "lifebuoy"
  | "music"
  | "open-book"
  | "paw"
  | "shirt"
  | "utensils"
  | "wheelchair"
  | "zap"
  | "globe"
  | "x";

type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
};

const paths: Record<IconName, React.ReactNode> = {
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></>,
  "arrow-right": <path d="M5 12h14m-5-5 5 5-5 5" />,
  play: <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />,
  video: <><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3v10l-6-3" /></>,
  database: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>,
  bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />,
  book: <><path d="M4 5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2V5Z" /><path d="M4 20a2 2 0 0 0 2 2h14v-4M9 8h7" /></>,
  chart: <path d="M4 19V9m6 10V5m6 14v-7m4 7H2" />,
  check: <path d="m5 12 4 4L19 6" />,
  "clipboard-check": <><rect x="5" y="4" width="14" height="18" rx="2" /><path d="M9 2h6v4H9zM9 14l2 2 4-4" /></>,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  "chevron-left": <path d="m15 6-6 6 6 6" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></>,
  cpu: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M10 10h4v4h-4zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4" /></>,
  document: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  "eye-off": <path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.5-.6 4.9-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />,
  flag: <path d="M5 21V4m0 0h11l-2 4 2 4H5" />,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 16-5-5-9 9" /></>,
  heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />,
  leaf: <><path d="M20 4c-8 0-14 4-14 10 0 3 2 5 5 5 6 0 9-7 9-15Z" /><path d="M4 21c2-5 6-9 12-12" /></>,
  location: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  logout: <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  message: <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" />,
  phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-1-1.6-1-2.6c0-1 .8-1.9 2-1.9h2a4 4 0 0 0 4-4C21 6.5 17 3 12 3Z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="15" cy="7.5" r="1" /></>,
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6" />,
  rocket: <><path d="M14 5c3-3 6-2 6-2s1 3-2 6l-6 6-4-4 6-6Z" /><path d="m9 14-4 1-2 4 6-2m2-8-1-4-4 2 2 3m5 5 1 5 4-4-3-1" /><circle cx="15" cy="8" r="1" /></>,
  scale: <path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0L5 7Zm14 0-3 7a3 3 0 0 0 6 0l-3-7Z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
  send: <path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" />,
  share: <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4m0-11-6.8 4" /></>,
  shield: <><path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>,
  sparkles: <path d="m12 3 1.2 3.8L17 8l-3.8 1.2L12 13l-1.2-3.8L7 8l3.8-1.2L12 3Zm-6 9 .9 2.1L9 15l-2.1.9L6 18l-.9-2.1L3 15l2.1-.9L6 12Zm11 2 1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2Z" />,
  sprout: <><path d="M12 21v-9" /><path d="M12 12c0-4-3-6-8-6 0 4 3 6 8 6Zm0-2c0-3.5 2.5-6 8-6 0 4-3 6-8 6" /></>,
  tag: <><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>,
  wallet: <><path d="M4 6h15a2 2 0 0 1 2 2v11H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h13" /><path d="M16 12h5v4h-5a2 2 0 0 1 0-4Z" /></>,
  // Biểu tượng lĩnh vực (trang Bắt đầu gây quỹ, bộ lọc lĩnh vực)
  basket: <path d="M3 10h18l-2 10H5L3 10Zm4 0 3-6m7 6-3-6M4.5 14h15M6 17.5h12" />,
  candle: <><rect x="9" y="10" width="6" height="10" rx="1" /><path d="M12 10V8m0-5c1.5 1.4 1.5 2.8 0 4-1.5-1.2-1.5-2.6 0-4ZM6 21h12" /></>,
  child: <><circle cx="12" cy="5" r="2.5" /><path d="M12 8.5V15m0 0-3 6m3-6 3 6M7 11l5-1.5 5 1.5" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></>,
  droplet: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Zm-2.5 11.5A2.5 2.5 0 0 0 12 17" />,
  elderly: <><circle cx="10" cy="4" r="2" /><path d="M10 7.5 9 13l2 3v5m-2-8-3 8m4.5-11.5 3.5 3M17 12v9m0-9a1.5 1.5 0 0 0-3 0" /></>,
  film: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4" /></>,
  football: <><circle cx="12" cy="12" r="9" /><path d="m12 8 3 2.2-1.2 3.6h-3.6L9 10.2 12 8Zm0 0V3m3 7.2 4.6-1.6m-5.8 5.2 2.8 4.2m-6.4-4.2-2.8 4.2M9 10.2 4.4 8.6" /></>,
  "hand-heart": <path d="M12 11 8.6 7.7A2.2 2.2 0 0 1 12 4.9a2.2 2.2 0 0 1 3.4 2.8L12 11ZM3 14h3l4 1h3.5a1.5 1.5 0 0 1 0 3H10m-4 3v-7m0 7h8l6.5-4.4a1.6 1.6 0 0 0-2-2.4L14 17" />,
  home: <path d="M3 11 12 4l9 7M5 9.5V20h14V9.5M10 20v-6h4v6" />,
  lifebuoy: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="m5.6 5.6 3.6 3.6m5.6 5.6 3.6 3.6m0-12.8-3.6 3.6m-5.6 5.6-3.6 3.6" /></>,
  music: <><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
  "open-book": <path d="M2 5h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2V5Zm20 0h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7V5Z" />,
  paw: <><circle cx="6.5" cy="10" r="1.8" /><circle cx="10" cy="5.5" r="1.8" /><circle cx="15" cy="5.5" r="1.8" /><circle cx="18.5" cy="10" r="1.8" /><path d="M7.5 18c0-3 2.2-5.5 4.5-5.5s4.5 2.5 4.5 5.3c0 2-1.6 3-3.2 2.6a5 5 0 0 0-2.6 0c-1.6.4-3.2-.4-3.2-2.4Z" /></>,
  shirt: <path d="M8 3 3 6l2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0Z" />,
  utensils: <path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10m10 0V3c-2.5 1-4 4-4 8h4" />,
  wheelchair: <><circle cx="9" cy="4" r="2" /><path d="M9 7v6h6l2 5h2M9 10h5M6 11.5a5 5 0 1 0 7.5 6.5" /></>,
  zap: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
    </>
  ),
  x: <path d="m6 6 12 12M18 6 6 18" />,
};

export function Icon({ name, size = 20, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
    >
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
        {paths[name]}
      </g>
    </svg>
  );
}
