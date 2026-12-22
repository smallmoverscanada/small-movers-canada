// Vercel serverless function — receives the quote form, emails it via Resend, and
// appends the lead to a Google Sheet (Apps Script web app).
// Env vars (set in Vercel):
//   RESEND_API_KEY            — Resend API key (required to email)
//   GOOGLE_SHEETS_WEBHOOK_URL — Apps Script /exec URL (optional; skipped if unset)
// The Resend "from" domain (smallmoverscanada.ca) must be verified in Resend.

const TO = 'info@smallmoverscanada.ca';
const FROM = 'Small Movers Canada <quote@smallmoverscanada.ca>';

// Partner routing: leads from a partner's cities are ALSO emailed to that partner.
// Match is case-insensitive against the form's "city" value. Add/remove partners
// or cities here.
const PARTNERS = [
  {
    email: 'smallmovers.ontario@gmail.com',
    cities: ['guelph', 'hamilton', 'kitchener', 'brantford', 'cambridge', 'burlington',
             'niagara falls', 'st. catharines',
             'mississauga', 'brampton', 'north york', 'oakville',
             'stoney creek', 'ancaster', 'grimsby', 'georgetown', 'maple', 'aurora',
             'port dover', 'binbrook', 'caledonia', 'acton', 'st. jacobs', 'smithville',
             'waterdown', 'dundas', 'welland', 'thorold', 'halton hills', 'milton',
             'woodstock', 'concord'],
  },
  {
    email: 'Sugam.passi07@gmail.com',
    cities: ['edmonton', 'sherwood park', 'fort saskatchewan', 'leduc',
             'spruce grove', 'beaumont', 'st. albert', 'st albert'],
  },
  {
    email: 'cargovanlogistics@gmail.com',
    cities: ['calgary', 'airdrie'],
  },
  {
    // Lower Mainland partner.
    email: 'vasylshelever6@gmail.com',
    cities: ['vancouver', 'surrey', 'north vancouver', 'richmond', 'langley', 'port moody',
             'white rock', 'pitt meadows', 'coquitlam', 'port coquitlam', 'burnaby', 'delta',
             'new westminster', 'west vancouver', 'ladner', 'tsawwassen', 'abbotsford',
             'maple ridge', 'chilliwack'],
  },
  {
    // Kelowna / Vernon partner.
    email: 'sheakearns77@gmail.com',
    cities: ['kelowna', 'vernon'],
  },
  {
    // Ibrahim — Kingston (eastern Ontario). Replaced Bill 2026-11-09.
    email: 'mmbawe8469@gmail.com',
    cities: ['kingston'],
  },
  {
    // Trigo Logistics (Meshack) — Saskatoon + satellites. Leads go to both addresses.
    email: 'Triglologistics@gmail.com',
    cities: ['saskatoon', 'warman', 'martensville'],
  },
  {
    email: 'appiahmeshack8@gmail.com',
    cities: ['saskatoon', 'warman', 'martensville'],
  },
  {
    // Vansh & Anmol Kapoor (Brothers Big Truck) — Winnipeg.
    email: 'brothersbigtruckwpg@gmail.com',
    cities: ['winnipeg'],
  },
  {
    // Salaman (A1 Property Solutions) — Ottawa area.
    email: 'a1propertysolutionsca@gmail.com',
    cities: ['ottawa', 'nepean', 'kanata', 'orleans'],
  },
  {
    // Brad (Oshawa / Durham area + GTA). Took over Toronto, East York, Markham,
    // Richmond Hill (from Muetez) and Etobicoke, Vaughan (from Sal) on 2026-12-16.
    email: 'pwservices24@gmail.com',
    cities: ['whitby', 'clarington', 'kawartha lakes', 'belleville', 'whitchurch-stouffville',
             'ajax', 'pickering', 'peterborough', 'oshawa', 'scarborough',
             'toronto', 'east york', 'markham', 'richmond hill', 'etobicoke', 'vaughan',
             'newmarket', 'georgina', 'bradford'],
  },
];

const esc = (s) =>
  String(s == null ? '' : s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const b = req.body || {};
  const lead = {
    name: (b.name || '').toString().trim(),
    email: (b.email || '').toString().trim(),
    phone: (b.phone || '').toString().trim(),
    date: (b.date || '').toString().trim(),
    city: (b.city || '').toString().trim(),
    details: (b.details || '').toString().trim(),
    // New fields appended at the END so existing sheet columns never shift.
    residence: (b.residence || '').toString().trim(),
    lead_type: (b.lead_type || '').toString().trim(),
    contact_preference: (b.contact_preference || '').toString().trim(),
  };

  if (!lead.name || !lead.email) {
    return res.status(400).json({ error: 'Name and email are required.' });
  }

  // Optional lead-quality fields — present only on Sal's city pages (extended form).
  // When absent, moveLines stays empty and behaviour is identical to before.
  const locText = (building, access, flights, floor) => {
    const b2 = (building || '').toString().trim();
    const a2 = (access || '').toString().trim();
    const f2 = (flights || '').toString().trim();
    const fl2 = (floor || '').toString().trim();
    const parts = [];
    if (b2) parts.push(b2);
    if (a2) {
      let a = a2;
      if (a2 === 'Stairs' && f2) a += ` (${f2} flights)`;
      else if (a2 === 'Elevator' && fl2) a += ` (floor ${fl2})`;
      parts.push(a);
    }
    return parts.join(', ');
  };
  const moveLines = [];
  const fromText = locText(b.from_building, b.from_access, b.from_flights, b.from_floor);
  const toText = locText(b.to_building, b.to_access, b.to_flights, b.to_floor);
  const moversText = (b.movers || '').toString().trim();
  if (fromText) moveLines.push(['Moving from', fromText]);
  if (toText) moveLines.push(['Moving to', toText]);
  if (moversText) moveLines.push(['Movers needed', moversText]);

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('RESEND_API_KEY is not set');
    return res.status(500).json({ error: 'Email service not configured.' });
  }

  const row = (label, val) =>
    `<tr><td style="padding:6px 12px;color:#555"><strong>${label}</strong></td>` +
    `<td style="padding:6px 12px">${esc(val) || '—'}</td></tr>`;

  const html = `
    <div style="font-family:Arial,sans-serif;color:#0E2A47">
      <h2 style="margin:0 0 12px">New Quote Request${lead.city ? ' — ' + esc(lead.city) : ''}</h2>
      <table style="border-collapse:collapse;font-size:14px">
        ${row('Name', lead.name)}
        ${row('Email', lead.email)}
        ${row('Phone', lead.phone)}
        ${row('Date of move', lead.date)}
        ${row('City', lead.city)}
        ${row("What they're moving", lead.details)}
        ${moveLines.map(([l, v]) => row(l, v)).join('')}
        ${lead.residence ? row('Residence', lead.residence) : ''}
        ${lead.lead_type ? row('Lead type', lead.lead_type) : ''}
        ${lead.contact_preference ? row('Preferred contact', lead.contact_preference) : ''}
      </table>
    </div>`;

  // Normalize accents (e.g. "Orléans" -> "orleans") so the form's displayed city
  // name still matches the unaccented slugs in each partner's cities list.
  const cityKey = lead.city.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const recipients = [TO];
  for (const partner of PARTNERS) {
    if (partner.cities.includes(cityKey)) recipients.push(partner.email);
  }

  const emailPromise = fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: recipients,
      reply_to: lead.email,
      subject: `New Quote Request${lead.city ? ' — ' + lead.city : ''}`,
      html,
    }),
  });

  const sheetUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
  if (!sheetUrl) {
    console.error('GOOGLE_SHEETS_WEBHOOK_URL is not set — lead emailed but NOT logged to the sheet');
  }
  // Append the optional move details to the EXISTING Details column as labelled text.
  // The tracker reads the sheet by column position, so we must not add new columns.
  const sheetDetails = moveLines.length
    ? (lead.details ? lead.details + '\n\n' : '') + 'Move details:\n' +
      moveLines.map(([l, v]) => `${l}: ${v}`).join('\n')
    : lead.details;
  const sheetLead = { ...lead, details: sheetDetails };
  const sheetPromise = sheetUrl
    ? fetch(sheetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sheetLead),
      })
    : Promise.resolve(null);

  const [emailResult, sheetResult] = await Promise.allSettled([emailPromise, sheetPromise]);

  // Email is the critical path — fail the request only if it didn't send.
  if (emailResult.status !== 'fulfilled' || !emailResult.value.ok) {
    const detail = emailResult.status === 'fulfilled'
      ? await emailResult.value.text().catch(() => '')
      : String(emailResult.reason);
    console.error('Resend failed:', detail);
    return res.status(502).json({ error: 'Could not send your request. Please call us instead.' });
  }

  // Sheet append is best-effort — log but don't fail the lead.
  if (sheetUrl && (sheetResult.status !== 'fulfilled' || !sheetResult.value.ok)) {
    const detail = sheetResult.status === 'fulfilled'
      ? sheetResult.value.status
      : String(sheetResult.reason);
    console.error('Sheet append failed:', detail);
  }

  // JS clients (fetch) get JSON; a plain form POST gets a redirect to the thank-you page.
  if ((req.headers['content-type'] || '').includes('application/json')) {
    return res.status(200).json({ ok: true });
  }
  res.statusCode = 303;
  res.setHeader('Location', '/thank-you/');
  res.end();
}
