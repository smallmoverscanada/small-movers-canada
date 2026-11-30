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
             'mississauga', 'brampton', 'etobicoke', 'north york', 'vaughan', 'oakville',
             'stoney creek', 'ancaster', 'grimsby', 'georgetown', 'maple', 'aurora',
             'port dover', 'binbrook', 'caledonia', 'acton', 'st. jacobs', 'smithville',
             'waterdown', 'dundas', 'welland', 'thorold', 'halton hills', 'milton',
             'woodstock', 'concord'],
  },
  {
    email: 'Sugam.passi07@gmail.com',
    cities: ['edmonton', 'sherwood park', 'fort saskatchewan', 'leduc',
             'spruce grove', 'beaumont'],
  },
  {
    email: 'cargovanlogistics@gmail.com',
    cities: ['calgary', 'airdrie'],
  },
  {
    email: 'fuller2008.19@gmail.com',
    cities: ['courtenay'],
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
    // Khalil (Sairon Logistics) — Barrie / Simcoe corridor (Newmarket to follow once that page is built).
    email: 'contact@saironlogistics.com',
    cities: ['barrie', 'innisfil', 'orillia', 'bradford', 'newmarket', 'georgina', 'wasaga beach'],
  },
  {
    // Vansh & Anmol Kapoor (Brothers Big Truck) — Winnipeg.
    email: 'brothersbigtruckwpg@gmail.com',
    cities: ['winnipeg'],
  },
  {
    // Steve Bourgoin (Perfect Brushes) — Thunder Bay.
    email: 'Perfectbrushesthunderbay@gmail.com',
    cities: ['thunder bay'],
  },
  {
    // Salaman (A1 Property Solutions) — Ottawa area.
    email: 'a1propertysolutionsca@gmail.com',
    cities: ['ottawa', 'nepean', 'kanata', 'orleans'],
  },
  {
    // Muetez — Toronto (Toronto, East York, Markham, Richmond Hill).
    email: 'muetaz2017@gmail.com',
    cities: ['toronto', 'east york', 'markham', 'richmond hill'],
  },
  {
    // Brad (Oshawa / Durham area).
    email: 'pwservices24@gmail.com',
    cities: ['whitby', 'clarington', 'kawartha lakes', 'belleville', 'whitchurch-stouffville',
             'ajax', 'pickering', 'peterborough', 'oshawa', 'scarborough'],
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
  const sheetPromise = sheetUrl
    ? fetch(sheetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(lead),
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
