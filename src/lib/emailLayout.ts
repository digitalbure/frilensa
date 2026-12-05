// One branded layout for every email Frilensa sends (notifications, reminders, booking acknowledgements).
// Built for email apps, not browsers: tables, inline styles, bgcolor attributes, no web fonts, no CSS classes,
// a max width of 560px, and real image links (embedded data: images are blocked by Gmail and others).
// The brand is Frilensa's own (Admin → Branding) for Frilensa's emails, or the business's for emails a
// business sends to its clients, with a small "Sent with Frilensa" line.

export interface EmailBrand {
  name: string;
  /** Absolute https URL of a PNG/JPEG/WebP logo, or "" to show the name instead. */
  logoUrl: string;
  /** Absolute https URL of the name as a picture (Frilensa's wordmark), shown beside the logo instead of the name text. */
  wordmarkUrl?: string;
  primaryColor: string;
  accentColor: string;
  /** Short text logo (initials) used when there's no image logo. */
  logoText?: string;
  supportEmail?: string;
  footerNote?: string;
  /** Social pages for the footer: label and https link, e.g. Facebook, Instagram. */
  socials?: { label: string; url: string }[];
  /** Show the name beside an image logo (Frilensa's own emails; a business's logo usually has its name already). */
  showNameWithLogo?: boolean;
}

export interface EmailContent {
  heading: string;
  /** Plain-text paragraphs; escaped here. */
  lines: string[];
  action?: { label: string; url: string };
  /** Replaces the default footer line (e.g. "Reply to this email to contact them"). */
  footer?: string;
  /** Shown in the inbox preview next to the subject; defaults to the first line. */
  preheader?: string;
  /** Adds "Sent with Frilensa" for emails a business sends through Frilensa. */
  poweredBy?: string;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const HEX = /^#[0-9a-f]{6}$/i;

/** A colour safe to put in a style attribute, or the fallback. */
export const safeColor = (c: unknown, fallback: string) => typeof c === 'string' && HEX.test(c.trim()) ? c.trim() : fallback;

/** Black or white, whichever reads better on the colour (WCAG relative luminance). */
export function textOn(hex: string) {
  const ch = (i: number) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  return L > 0.45 ? '#0f172a' : '#ffffff';
}

const safeUrl = (u: unknown) => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : '';

export function renderEmail(brand: EmailBrand, c: EmailContent): { html: string; text: string } {
  const primary = safeColor(brand.primaryColor, '#0284c7');
  const accent = safeColor(brand.accentColor, '#14b8a6');
  const onPrimary = textOn(primary);
  const logo = safeUrl(brand.logoUrl);
  const wordmark = brand.showNameWithLogo ? safeUrl(brand.wordmarkUrl || '') : '';
  const name = brand.name || 'Frilensa';
  const initials = (brand.logoText || name).replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'F';
  const actionUrl = c.action ? safeUrl(c.action.url) : '';
  const preheader = (c.preheader || c.lines[0] || c.heading).slice(0, 140);
  const socials = (brand.socials || []).map(x => ({ label: String(x.label || '').slice(0, 20), url: safeUrl(x.url) })).filter(x => x.label && x.url);
  const support = brand.supportEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(brand.supportEmail) ? brand.supportEmail : '';

  const header = logo
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="#ffffff" style="background:#ffffff;border-radius:10px;padding:${wordmark ? '5px 12px 5px 5px' : '5px'};line-height:0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="line-height:0"><img src="${esc(logo)}" alt="${wordmark ? '' : esc(name)}" height="36" style="display:block;height:36px;width:auto;max-width:${brand.showNameWithLogo ? 36 : 160}px;border:0;outline:none"></td>${wordmark ? `<td style="padding-left:9px;line-height:0"><img src="${esc(wordmark)}" alt="${esc(name)}" height="26" style="display:block;height:26px;width:auto;max-width:150px;border:0;outline:none"></td>` : ''}</tr></table></td>
${wordmark ? '' : brand.showNameWithLogo ? `<td style="padding-left:12px;font:700 18px/1.2 Arial,Helvetica,sans-serif;color:${onPrimary}">${esc(name)}</td>` : ''}</tr></table>`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="${onPrimary === '#ffffff' ? '#ffffff' : '#0f172a'}" style="background:${onPrimary === '#ffffff' ? '#ffffff' : '#0f172a'};border-radius:8px;padding:6px 9px;font:700 14px/1 Arial,Helvetica,sans-serif;color:${primary}">${esc(initials)}</td>
<td style="padding-left:10px;font:700 16px/1.2 Arial,Helvetica,sans-serif;color:${onPrimary}">${esc(name)}</td></tr></table>`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9" style="background:#f1f5f9"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%">
<tr><td bgcolor="${primary}" style="background:${primary};border-radius:14px 14px 0 0;padding:18px 24px">${header}</td></tr>
<tr><td bgcolor="${accent}" style="background:${accent};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 14px 14px;padding:24px">
<h1 style="margin:0 0 14px;font:700 19px/1.3 Arial,Helvetica,sans-serif;color:#0f172a">${esc(c.heading)}</h1>
${c.lines.filter(Boolean).map(l => `<p style="margin:0 0 10px;font:14px/1.55 Arial,Helvetica,sans-serif;color:#334155">${esc(l)}</p>`).join('\n')}
${actionUrl ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 4px"><tr><td bgcolor="${primary}" style="background:${primary};border-radius:10px">
<a href="${esc(actionUrl)}" style="display:inline-block;padding:11px 18px;font:700 14px/1 Arial,Helvetica,sans-serif;color:${onPrimary};text-decoration:none;border-radius:10px">${esc(c.action!.label)}</a></td></tr></table>` : ''}
</td></tr>
<tr><td style="padding:16px 8px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#64748b;text-align:center">
${socials.length ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 10px"><tr>${socials.map(x => `<td style="padding:0 4px"><a href="${esc(x.url)}" style="display:inline-block;padding:7px 14px;border:1px solid ${primary};border-radius:20px;font:700 12px/1 Arial,Helvetica,sans-serif;color:${primary};text-decoration:none">${esc(x.label)}</a></td>`).join('')}</tr></table>` : ''}
${c.footer ? `<p style="margin:0 0 6px">${esc(c.footer)}</p>` : ''}
${brand.footerNote ? `<p style="margin:0 0 6px">${esc(brand.footerNote)}</p>` : ''}
${support ? `<p style="margin:0 0 6px">Questions? <a href="mailto:${esc(support)}" style="color:${primary};text-decoration:underline">${esc(support)}</a></p>` : ''}
${c.poweredBy ? `<p style="margin:0;color:#94a3b8">${esc(c.poweredBy)}</p>` : ''}
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    c.heading, '', ...c.lines.filter(Boolean),
    ...(actionUrl ? ['', `${c.action!.label}: ${actionUrl}`] : []),
    '', '--', ...socials.map(x => `${x.label}: ${x.url}`), ...[c.footer, brand.footerNote, support ? `Questions? ${support}` : '', c.poweredBy].filter(Boolean) as string[]
  ].join('\n');
  return { html, text };
}
