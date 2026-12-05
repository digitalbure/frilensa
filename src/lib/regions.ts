// Where Frilensa is open. It launches in Fiji and rolls out across the Pacific one country at a time: an admin
// switches a country on in Admin → Access → Regions (no code change). Where someone says their business is based
// is self-declared (it can't be checked reliably), so it is used to route people, not as a security boundary.
// Pure lists and rules, shared by the app and the server, so they can be tested.

export interface Country { code: string; name: string }

/** Pacific island countries and territories first (the roll-out list), then a catch-all. */
export const COUNTRIES: Country[] = [
  { code: 'FJ', name: 'Fiji' },
  { code: 'WS', name: 'Samoa' },
  { code: 'TO', name: 'Tonga' },
  { code: 'VU', name: 'Vanuatu' },
  { code: 'SB', name: 'Solomon Islands' },
  { code: 'PG', name: 'Papua New Guinea' },
  { code: 'KI', name: 'Kiribati' },
  { code: 'TV', name: 'Tuvalu' },
  { code: 'NR', name: 'Nauru' },
  { code: 'CK', name: 'Cook Islands' },
  { code: 'NU', name: 'Niue' },
  { code: 'NC', name: 'New Caledonia' },
  { code: 'PF', name: 'French Polynesia' },
  { code: 'MH', name: 'Marshall Islands' },
  { code: 'FM', name: 'Micronesia' },
  { code: 'PW', name: 'Palau' },
  { code: 'AS', name: 'American Samoa' },
  { code: 'WF', name: 'Wallis and Futuna' },
  { code: 'TK', name: 'Tokelau' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'AU', name: 'Australia' },
  { code: 'XX', name: 'Somewhere else' }
];

export const COUNTRY_CODES = new Set(COUNTRIES.map(c => c.code));
export const countryName = (code: string) => COUNTRIES.find(c => c.code === code)?.name || 'your country';

export interface RegionSettings {
  /** Countries where sign-up is open (ISO codes). */
  enabled: string[];
}

export const DEFAULT_REGIONS: RegionSettings = { enabled: ['FJ'] };

/** Keeps only known countries ("somewhere else" can never be switched on); Fiji stays on when nothing is chosen. */
export function cleanRegions(input: any): RegionSettings {
  const list = Array.isArray(input?.enabled) ? input.enabled : DEFAULT_REGIONS.enabled;
  const enabled = [...new Set(list.map((c: unknown) => String(c).toUpperCase()).filter((c: string) => COUNTRY_CODES.has(c) && c !== 'XX'))] as string[];
  return { enabled: enabled.length ? enabled : [...DEFAULT_REGIONS.enabled] };
}

/** A country code from a form, or "" when it isn't one we know. */
export const cleanCountry = (v: unknown) => { const c = String(v ?? '').toUpperCase(); return COUNTRY_CODES.has(c) ? c : ''; };

export const isOpenIn = (settings: RegionSettings, code: string) => settings.enabled.includes(code);

/** What someone outside the open countries is told. */
export function regionMessage(code: string, appName = 'Frilensa') {
  const where = code === 'XX' || !code ? 'your region' : countryName(code);
  return {
    title: `${appName} isn't in ${where} yet`,
    body: `We're starting in Fiji and rolling out across the Pacific, one country at a time. Leave your email and we'll let you know the moment ${appName} opens for ${where}.`
  };
}

/** Interests people can tick when asking for updates (the same names as the first-login walkthrough). */
export const UPDATE_ROLES = ['freelancer', 'consultant', 'small_business', 'rentals', 'agency', 'bookkeeper', 'other'];
