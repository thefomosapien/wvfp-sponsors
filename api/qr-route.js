const { waitUntil } = require('@vercel/functions');
const routes = {
  's27/e-en': ['registration', 'esperanza', 'qr', 'bulletin-en'],
  's27/e-es': ['registration', 'esperanza', 'qr', 'bulletin-es'],
  's27/m-en': ['registration', 'monticello', 'qr', 'newsletter-pdf-en'],
  's27/m-es': ['registration', 'monticello', 'qr', 'newsletter-pdf-es'],
  's27/m-news-en': ['registration', 'monticello', 'newsletter', 'click-en'],
  's27/m-news-es': ['registration', 'monticello', 'newsletter', 'click-es'],
  's27/friend-print': ['registration', 'bring-a-friend', 'qr', 'printable'],
  's27/sp-handout': ['sponsorship', 'board', 'qr', 'handout'],
  's27/sp-pdf': ['sponsorship', 'sponsor-site', 'qr', 'website-pdf'],
  's27/sp-email': ['sponsorship', 'sponsor-outreach', 'email', 'direct'],
  'play': ['registration', 'citywide', 'qr', 'vinyl-banner', 'wvfp_spring27_registration'],
};

const destinations = {
  registration: 'https://www.wvfastpitch.org/Default.aspx?tabid=861530',
  sponsorship: 'https://sponsors.wvfastpitch.org/#inquire',
};

const headers = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

function getRoute(request) {
  const url = new URL(request.url);
  const publicPath = url.pathname.match(/^\/(s\d{2})\/([a-z0-9-]+)\/?$/);
  const evergreen = url.pathname === '/play'
    || (url.pathname === '/api/qr-route' && url.searchParams.get('placement') === 'play');
  const season = publicPath?.[1] ?? url.searchParams.get('season');
  const placement = publicPath?.[2] ?? url.searchParams.get('placement');
  if (!evergreen && (!/^s\d{2}$/.test(season ?? '') || !/^[a-z0-9-]+$/.test(placement ?? ''))) return null;
  const routeId = evergreen ? 'play' : season + '/' + placement;
  if (!Object.hasOwn(routes, routeId)) return null;
  const [campaign, source, medium, content, overrideCampaign] = routes[routeId];
  const destination = new URL(destinations[campaign]);
  destination.searchParams.set('utm_source', source);
  destination.searchParams.set('utm_medium', medium);
  destination.searchParams.set('utm_campaign', overrideCampaign ?? 'wvfp_spring' + season.slice(1) + '_' + campaign);
  destination.searchParams.set('utm_content', content);
  destination.searchParams.set('qr_id', routeId.replace('/', '-'));
  return { routeId, destination: destination.href };
}

function shouldCount(request) {
  return request.method === 'GET'
    && !/bot|crawler|spider|preview|facebookexternalhit|slackbot|whatsapp/i.test(request.headers.get('user-agent') ?? '')
    && !/prefetch|preview|prerender/i.test([
      request.headers.get('purpose'), request.headers.get('sec-purpose'),
    ].join(' '));
}

async function recordVisit(routeId) {
  const { QR_COLLECTOR_URL: endpoint, QR_COLLECTOR_TOKEN: token } = process.env;
  if (!endpoint || !token) return;
  try {
    const url = new URL(endpoint);
    if (url.origin !== 'https://script.google.com' || !/^\/macros\/s\/[\w-]+\/exec$/.test(url.pathname)
      || url.username || url.password || url.search || url.hash) throw new Error('Invalid collector URL');
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ routeId, token }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok || (await response.json()).ok !== true) {
      console.warn('QR collector did not confirm write', routeId);
    }
  } catch {
    console.warn('QR collector request failed', routeId);
  }
}

module.exports = {
  fetch(request) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response('Method not allowed', { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
    }
    const route = getRoute(request);
    if (!route) return new Response(request.method === 'HEAD' ? null : 'Link not found', { status: 404, headers });
    if (shouldCount(request)) waitUntil(recordVisit(route.routeId));
    return new Response(null, { status: 302, headers: { ...headers, Location: route.destination } });
  },
};
