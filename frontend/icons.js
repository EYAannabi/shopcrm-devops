// Icônes et illustrations produits en SVG intégré : aucune ressource externe (la démo marche hors ligne)

const ICON_PATHS = {
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L22 7H6"/>',
  store: '<path d="M6 7h12l1 14H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  crown: '<path d="M3 18h18l-1.5-10-5 4L12 5l-2.5 7-5-4L3 18z"/><path d="M3 21h18"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3z"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8C9 8 7 7 7.5 5S11 4.5 12 8zM12 8c3 0 5-1 4.5-3S13 4.5 12 8z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
  euro: '<path d="M18 6.5A7 7 0 1 0 18 17.5"/><path d="M4 10h10M4 14h10"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-6"/>',
  truck: '<path d="M1 6h13v10H1zM14 10h4l3 3v3h-7z"/><circle cx="5.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  percent: '<path d="M19 5L5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 0 0-4V6H3v2z"/><path d="M13 6v2M13 11v2M13 16v2"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
};

const icon = (name, cls = '') =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;

// ---------- Illustrations produits ----------
const PRODUCT_THEMES = {
  keyboard: ['#6366f1', '#a855f7'],
  mouse: ['#0ea5e9', '#6366f1'],
  monitor: ['#0f172a', '#334155'],
  headphones: ['#f97316', '#ec4899'],
  speaker: ['#10b981', '#0ea5e9'],
  backpack: ['#f59e0b', '#ef4444'],
  generic: ['#64748b', '#94a3b8'],
};

function keyboardArt() {
  const colors = ['#f472b6', '#a78bfa', '#60a5fa', '#34d399', '#fbbf24', '#fb7185'];
  let keys = '';
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 10; c += 1) {
      keys += `<rect x="${38 + c * 12.6}" y="${56 + r * 12}" width="10" height="9" rx="2" fill="#1e1b4b" stroke="${colors[(r + c) % colors.length]}" stroke-width="1.2"/>`;
    }
  }
  return `<rect x="30" y="48" width="140" height="56" rx="9" fill="#111827"/>${keys}
    <rect x="62" y="92" width="76" height="8" rx="2" fill="#1e1b4b" stroke="#a78bfa" stroke-width="1.2"/>`;
}

const ART = {
  keyboard: keyboardArt,
  mouse: () => `<ellipse cx="100" cy="74" rx="30" ry="44" fill="#f8fafc"/><ellipse cx="100" cy="74" rx="30" ry="44" fill="url(#shine)"/>
    <path d="M100 30v30" stroke="#94a3b8" stroke-width="2"/><rect x="96" y="40" width="8" height="14" rx="4" fill="#6366f1"/>
    <path d="M78 104c10 8 34 8 44 0" stroke="#38bdf8" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  monitor: () => `<rect x="34" y="22" width="132" height="80" rx="6" fill="#020617" stroke="#475569" stroke-width="2"/>
    <rect x="40" y="28" width="120" height="68" rx="3" fill="url(#screen)"/>
    <path d="M52 80l22-22 16 14 22-26 36 34" stroke="#fff" stroke-opacity=".75" stroke-width="3" fill="none" stroke-linejoin="round"/>
    <rect x="92" y="102" width="16" height="16" fill="#475569"/><rect x="70" y="116" width="60" height="6" rx="3" fill="#64748b"/>`,
  headphones: () => `<path d="M52 86V70a48 48 0 0 1 96 0v16" stroke="#1f2937" stroke-width="9" fill="none" stroke-linecap="round"/>
    <rect x="38" y="78" width="28" height="42" rx="12" fill="#111827"/><rect x="134" y="78" width="28" height="42" rx="12" fill="#111827"/>
    <rect x="44" y="86" width="16" height="26" rx="7" fill="#fb923c"/><rect x="140" y="86" width="16" height="26" rx="7" fill="#fb923c"/>`,
  speaker: () => `<rect x="62" y="20" width="76" height="104" rx="30" fill="#0f172a"/>
    <circle cx="100" cy="82" r="24" fill="#1e293b" stroke="#34d399" stroke-width="3"/><circle cx="100" cy="82" r="9" fill="#34d399"/>
    <circle cx="100" cy="42" r="8" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
    <path d="M150 62a26 26 0 0 1 0 40M160 52a40 40 0 0 1 0 60" stroke="#fff" stroke-opacity=".7" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  backpack: () => `<path d="M82 30a18 18 0 0 1 36 0" stroke="#7c2d12" stroke-width="6" fill="none"/>
    <rect x="58" y="30" width="84" height="96" rx="24" fill="#b45309"/>
    <rect x="72" y="74" width="56" height="40" rx="10" fill="#92400e"/><path d="M72 88h56" stroke="#fbbf24" stroke-width="3"/>
    <rect x="94" y="80" width="12" height="5" rx="2" fill="#fbbf24"/>`,
  generic: () => `<path d="M100 26l46 24v46l-46 24-46-24V50z" fill="#f8fafc" fill-opacity=".9"/>
    <path d="M54 50l46 24 46-24M100 74v46" stroke="#64748b" stroke-width="3" fill="none"/>`,
};

function productKind(p) {
  const n = `${p.name} ${p.category}`.toLowerCase();
  if (n.includes('clavier') || n.includes('keyboard')) return 'keyboard';
  if (n.includes('souris') || n.includes('mouse')) return 'mouse';
  if (n.includes('écran') || n.includes('ecran') || n.includes('moniteur')) return 'monitor';
  if (n.includes('casque')) return 'headphones';
  if (n.includes('enceinte') || n.includes('haut-parleur')) return 'speaker';
  if (n.includes('sac')) return 'backpack';
  return 'generic';
}

// Illustration SVG (produits sans photo, par exemple ajoutés par l'admin)
function productIllustration(p, cls = '') {
  const kind = productKind(p);
  const [a, b] = PRODUCT_THEMES[kind];
  const id = `g${p.id}${cls.replace(/\W/g, '')}`;
  return `<svg class="product-art ${cls}" viewBox="0 0 200 140" role="img" aria-label="${esc(p.name)}">
    <defs>
      <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#ec4899"/></linearGradient>
      <radialGradient id="shine" cx=".35" cy=".25" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#cbd5e1" stop-opacity=".4"/></radialGradient>
    </defs>
    <rect width="200" height="140" fill="url(#${id})"/>
    <circle cx="170" cy="20" r="46" fill="#fff" fill-opacity=".08"/><circle cx="20" cy="130" r="40" fill="#fff" fill-opacity=".08"/>
    ${ART[kind]()}
  </svg>`;
}

// ---------- Photos réelles des produits ----------
// Photos sous licence libre (Wikimedia Commons / Flickr), redimensionnées sans recadrage.
// Les crédits sont obligatoires (licences CC BY / BY-SA / BY-ND) : affichés via le lien « Crédits photos » du pied de page.
const PHOTO_CREDITS = {
  keyboard: { title: 'Logitech G910', author: 'Sinchen.Lin', license: 'CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Logitech-g910_(16093947623).jpg' },
  mouse: { title: 'A wireless computer mouse', author: 'Pixloom', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:A_wireless_computer_mouse.jpg' },
  monitor: { title: 'LG Gaming Monitor 27inch', author: 'TheBetterDay', license: 'CC BY-ND 2.0', url: 'https://www.flickr.com/photos/94977883@N08/49107794656' },
  headphones: { title: 'Bose QuietComfort 25', author: 'Florian Fuchs', license: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Bose_QuietComfort_25_Acoustic_Noise_Cancelling_Headphones_with_Carry_Case.jpg' },
  speaker: { title: 'JBL Flip 3 bluetooth speaker', author: 'Trougnouf', license: 'CC BY 4.0', url: 'https://commons.wikimedia.org/wiki/File:JBL_Flip_3_bluetooth_speaker_(DSCF2653).jpg' },
  backpack: { title: 'Golla Tulip Gray laptop backpack', author: 'Miia Sample', license: 'CC BY-SA 2.0', url: 'https://www.flickr.com/photos/78835633@N00/2416650578' },
};

// Photo réelle si on en a une pour ce type de produit, sinon illustration SVG
function productArt(p, cls = '') {
  const kind = productKind(p);
  if (!PHOTO_CREDITS[kind]) return productIllustration(p, cls);
  return `<img class="product-art product-photo ${cls}" src="img/products/${kind}.jpg" alt="${esc(p.name)}">`;
}
