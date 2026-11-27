'use strict';
// Rex Store — بدون أي مكتبات خارجية. التشغيل: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUB = path.join(__dirname, 'public');
const SESSION_HOURS = 12;
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- كلمات المرور ---------- */
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
const verify = (pw, stored) => {
  const [s, h] = stored.split(':');
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, s, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/* ---------- قاعدة البيانات (ملف JSON مع كتابة آمنة) ---------- */
let db;
const save = () => {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
};
const nid = () => db.meta.nextId++;

function init() {
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    const s = db.settings, old = s.heroTitle === 'REX'; // ترقية من النسخة الأولى
    if (old) Object.assign(s, { heroTitle: 'سكربتات وخدمات فايف ام', heroText: 'نقدم لك سكربتات جاهزة وبرمجة مخصصة وحل لمشاكل السيرفرات، لنساعدك في بناء سيرفرك بأعلى مستوى.' });
    if (s.heroTag === undefined) s.heroTag = 'مركزك الأول لكل ما يخص فايف ام';
    if (s.heroAccent === undefined) s.heroAccent = 'بجودة احترافية';
    save(); return;
  }
  const generated = !process.env.ADMIN_PASSWORD;
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(5).toString('hex');
  db = {
    meta: { nextId: 100, secret: crypto.randomBytes(32).toString('hex') },
    admin: { user: process.env.ADMIN_USER || 'admin', pass: hash(pw) },
    settings: {
      storeName: 'Rex Store', tagline: 'سكربتات وخدمات FiveM',
      heroTag: 'مركزك الأول لكل ما يخص فايف ام', heroTitle: 'سكربتات وخدمات فايف ام', heroAccent: 'بجودة احترافية',
      heroText: 'نقدم لك سكربتات جاهزة وبرمجة مخصصة وحل لمشاكل السيرفرات، لنساعدك في بناء سيرفرك بأعلى مستوى.',
      whatsapp: '966500000000', email: '', discord: '', currency: 'ر.س'
    },
    categories: [
      { id: 1, name: 'سكربتات CFW' }, { id: 2, name: 'سكربتات QBCore' },
      { id: 3, name: 'خدمات برمجية' }, { id: 4, name: 'حلول السيرفرات' }
    ],
    products: [
      { id: 10, name: 'نظام وظائف متكامل (مثال)', desc: 'منتج تجريبي — عدّله أو احذفه من لوحة التحكم.', price: 150, oldPrice: 200, category: 1, stock: -1, image: '', features: 'واجهة عربية\nسهل التعديل\nدعم فني', active: true },
      { id: 11, name: 'إصلاح مشاكل السيرفر (مثال)', desc: 'فحص وإصلاح الأخطاء والأداء. منتج تجريبي.', price: 100, oldPrice: 0, category: 4, stock: -1, image: '', features: 'فحص الـ console\nتحسين الأداء', active: true }
    ],
    orders: [], customers: [], portfolio: [],
    faq: [
      { id: 20, q: 'كيف أطلب؟', a: 'أضف المنتج للسلة، عبّي بياناتك، وتنفتح لك رسالة واتساب جاهزة للإرسال.' },
      { id: 21, q: 'متى يتم التسليم؟', a: 'بعد تأكيد الطلب والدفع نتواصل معك عبر واتساب لتسليم الملفات.' }
    ]
  };
  save();
  console.log('\n=== تم إنشاء حساب المدير ===');
  console.log('المستخدم :', db.admin.user);
  console.log('كلمة المرور:', pw, generated ? '(غيّرها من لوحة التحكم)' : '');
  console.log('============================\n');
}
init();

/* ---------- الجلسات (توقيع HMAC، بدون تخزين) ---------- */
const sign = p => crypto.createHmac('sha256', db.meta.secret).update(p).digest('base64url');
const makeToken = () => { const p = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_HOURS * 36e5 })).toString('base64url'); return p + '.' + sign(p); };
function isAdmin(req) {
  const m = /(?:^|;\s*)rex_session=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [p, s] = m[1].split('.');
  if (!p || !s) return false;
  const good = sign(p);
  if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return false;
  try { return JSON.parse(Buffer.from(p, 'base64url')).exp > Date.now(); } catch { return false; }
}
const cookie = (v, age) => `rex_session=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` + (process.env.HTTPS === '1' ? '; Secure' : '');

const attempts = new Map(); // حماية من تخمين كلمة المرور
const tooMany = ip => { const a = attempts.get(ip); return a && a.n >= 5 && Date.now() - a.t < 6e5; };
const failed = ip => { const a = attempts.get(ip) || { n: 0 }; attempts.set(ip, { n: a.n + 1, t: Date.now() }); };

/* ---------- أدوات ---------- */
const send = (res, code, obj, headers = {}) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
};
const readBody = req => new Promise((ok, no) => {
  let b = '', n = 0;
  req.on('data', c => { n += c.length; if (n > 1e6) { no(new Error('big')); req.destroy(); } else b += c; });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('json')); } });
});
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const digits = v => String(v ?? '').replace(/\D/g, '');

const SCHEMA = {
  products: { name: ['s', 120], desc: ['s', 2000], price: ['n'], oldPrice: ['n'], category: ['n'], stock: ['n'], image: ['s', 500], features: ['s', 1500], active: ['b'] },
  categories: { name: ['s', 80] },
  portfolio: { title: ['s', 120], desc: ['s', 1000], image: ['s', 500], link: ['s', 500] },
  faq: { q: ['s', 300], a: ['s', 2000] }
};
function clean(coll, body) {
  const o = {};
  for (const [k, [t, max]] of Object.entries(SCHEMA[coll])) {
    if (!(k in body)) continue;
    o[k] = t === 's' ? str(body[k], max) : t === 'b' ? !!body[k] : num(body[k]);
  }
  for (const k of ['image', 'link']) if (o[k] && !/^(https:\/\/|\/)/.test(o[k])) o[k] = '';
  if (o.price !== undefined) o.price = Math.max(0, o.price);
  if (o.stock !== undefined) o.stock = Math.floor(o.stock);
  return o;
}
const STATUSES = ['new', 'processing', 'paid', 'delivered', 'cancelled'];

function stats() {
  const done = db.orders.filter(o => ['paid', 'delivered'].includes(o.status));
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    const day = db.orders.filter(o => o.createdAt.slice(0, 10) === d);
    days.push({ date: d, orders: day.length, revenue: day.filter(o => ['paid', 'delivered'].includes(o.status)).reduce((s, o) => s + o.total, 0) });
  }
  const top = {};
  done.forEach(o => o.items.forEach(i => { top[i.name] = (top[i.name] || 0) + i.qty; }));
  return {
    revenue: done.reduce((s, o) => s + o.total, 0), orders: db.orders.length,
    newOrders: db.orders.filter(o => o.status === 'new').length,
    customers: db.customers.length, products: db.products.length,
    byStatus: STATUSES.map(s => ({ status: s, n: db.orders.filter(o => o.status === s).length })),
    days, top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, qty]) => ({ name, qty }))
  };
}

function createOrder(b) {
  const name = str(b.name, 80), phone = digits(b.phone);
  if (name.length < 2) throw new Error('الاسم مطلوب');
  if (phone.length < 8 || phone.length > 15) throw new Error('رقم الجوال غير صحيح');
  const items = [];
  for (const it of Array.isArray(b.items) ? b.items.slice(0, 30) : []) {
    const p = db.products.find(x => x.id === +it.id && x.active);
    const qty = Math.min(99, Math.max(1, Math.floor(num(it.qty) || 1)));
    if (!p) throw new Error('منتج غير متوفر');
    if (p.stock >= 0 && qty > p.stock) throw new Error(`الكمية المتاحة من «${p.name}» هي ${p.stock}`);
    items.push({ id: p.id, name: p.name, price: p.price, qty });
  }
  const type = b.type === 'custom' ? 'custom' : 'cart';
  const custom = type === 'custom' ? { title: str(b.custom?.title, 120), desc: str(b.custom?.desc, 2000), budget: str(b.custom?.budget, 40) } : null;
  if (type === 'cart' && !items.length) throw new Error('السلة فارغة');
  if (type === 'custom' && (!custom.title || !custom.desc)) throw new Error('اكتب عنوان الطلب ووصفه');
  for (const it of items) { const p = db.products.find(x => x.id === it.id); if (p.stock >= 0) p.stock -= it.qty; }
  let c = db.customers.find(x => x.phone === phone);
  if (!c) { c = { id: nid(), name, phone, note: '', createdAt: new Date().toISOString() }; db.customers.push(c); }
  else c.name = name;
  const id = nid();
  const order = { id, code: 'RX-' + id, customerId: c.id, customerName: name, phone, type, items, custom, note: str(b.note, 500), total: items.reduce((s, i) => s + i.price * i.qty, 0), status: 'new', createdAt: new Date().toISOString() };
  db.orders.push(order); save();
  const cur = db.settings.currency;
  const lines = [`طلب جديد ${order.code}`, `الاسم: ${name}`, `الجوال: ${phone}`];
  items.forEach(i => lines.push(`- ${i.name} × ${i.qty} = ${i.price * i.qty} ${cur}`));
  if (items.length) lines.push(`الإجمالي: ${order.total} ${cur}`);
  if (custom) lines.push(`طلب خاص: ${custom.title}`, custom.desc, custom.budget ? `الميزانية: ${custom.budget}` : '');
  if (order.note) lines.push(`ملاحظات: ${order.note}`);
  return { ok: true, code: order.code, whatsapp: `https://wa.me/${digits(db.settings.whatsapp)}?text=${encodeURIComponent(lines.filter(Boolean).join('\n'))}` };
}

/* ---------- المسارات ---------- */
async function api(req, res, url) {
  const p = url.pathname, m = req.method, ip = req.socket.remoteAddress;
  if (m !== 'GET' && !(req.headers['content-type'] || '').startsWith('application/json') && m !== 'DELETE')
    return send(res, 415, { error: 'JSON only' });

  if (p === '/api/public' && m === 'GET') {
    const { storeName, tagline, heroTag, heroTitle, heroAccent, heroText, whatsapp, email, discord, currency } = db.settings;
    return send(res, 200, { settings: { storeName, tagline, heroTag, heroTitle, heroAccent, heroText, whatsapp, email, discord, currency }, categories: db.categories, products: db.products.filter(x => x.active), portfolio: db.portfolio, faq: db.faq });
  }
  if (p === '/api/orders' && m === 'POST') {
    try { return send(res, 200, createOrder(await readBody(req))); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/admin/login' && m === 'POST') {
    if (tooMany(ip)) return send(res, 429, { error: 'محاولات كثيرة، انتظر 10 دقائق' });
    const b = await readBody(req).catch(() => ({}));
    if (b.user === db.admin.user && verify(String(b.pass || ''), db.admin.pass)) {
      attempts.delete(ip);
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(makeToken(), SESSION_HOURS * 3600) });
    }
    failed(ip); return send(res, 401, { error: 'بيانات الدخول غير صحيحة' });
  }
  if (p === '/api/admin/logout') return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });

  if (!p.startsWith('/api/admin/')) return send(res, 404, { error: 'Not found' });
  if (!isAdmin(req)) return send(res, 401, { error: 'غير مصرّح' });
  const parts = p.split('/').slice(3), [r, idRaw] = parts, id = +idRaw;

  if (r === 'me') return send(res, 200, { ok: true, user: db.admin.user });
  if (r === 'stats') return send(res, 200, stats());
  if (r === 'backup') {
    const { admin, meta, ...safe } = db;
    return send(res, 200, safe, { 'Content-Disposition': `attachment; filename="rex-backup-${new Date().toISOString().slice(0, 10)}.json"` });
  }
  if (r === 'settings') {
    if (m === 'GET') return send(res, 200, db.settings);
    if (m === 'PUT') {
      const b = await readBody(req);
      for (const k of Object.keys(db.settings)) if (k in b) db.settings[k] = str(b[k], 600);
      db.settings.whatsapp = digits(db.settings.whatsapp);
      save(); return send(res, 200, db.settings);
    }
  }
  if (r === 'password' && m === 'POST') {
    const b = await readBody(req);
    if (!verify(String(b.current || ''), db.admin.pass)) return send(res, 400, { error: 'كلمة المرور الحالية خاطئة' });
    if (String(b.next || '').length < 8) return send(res, 400, { error: 'الجديدة لازم تكون 8 خانات على الأقل' });
    db.admin.pass = hash(String(b.next));
    db.meta.secret = crypto.randomBytes(32).toString('hex'); // إنهاء كل الجلسات القديمة
    save(); return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
  }
  if (SCHEMA[r]) {
    const list = db[r];
    if (m === 'GET' && !idRaw) return send(res, 200, list);
    if (m === 'POST') { const o = { id: nid(), ...clean(r, await readBody(req)) }; if (r === 'products') { o.active ??= true; o.stock ??= -1; } list.push(o); save(); return send(res, 200, o); }
    const item = list.find(x => x.id === id);
    if (!item) return send(res, 404, { error: 'غير موجود' });
    if (m === 'PUT') { Object.assign(item, clean(r, await readBody(req))); save(); return send(res, 200, item); }
    if (m === 'DELETE') {
      if (r === 'categories' && db.products.some(x => x.category === id)) return send(res, 400, { error: 'التصنيف مستخدم في منتجات' });
      db[r] = list.filter(x => x.id !== id); save(); return send(res, 200, { ok: true });
    }
  }
  if (r === 'orders') {
    if (m === 'GET') return send(res, 200, [...db.orders].reverse());
    const o = db.orders.find(x => x.id === id);
    if (!o) return send(res, 404, { error: 'غير موجود' });
    if (m === 'PUT') {
      const b = await readBody(req);
      if (!STATUSES.includes(b.status)) return send(res, 400, { error: 'حالة غير صحيحة' });
      const restock = (dir) => o.items.forEach(i => { const p = db.products.find(x => x.id === i.id); if (p && p.stock >= 0) p.stock += dir * i.qty; });
      if (b.status === 'cancelled' && o.status !== 'cancelled') restock(+1);
      if (o.status === 'cancelled' && b.status !== 'cancelled') restock(-1);
      o.status = b.status; save(); return send(res, 200, o);
    }
    if (m === 'DELETE') { db.orders = db.orders.filter(x => x.id !== id); save(); return send(res, 200, { ok: true }); }
  }
  if (r === 'customers') {
    if (m === 'GET') return send(res, 200, db.customers.map(c => {
      const os = db.orders.filter(o => o.customerId === c.id);
      return { ...c, orders: os.length, spent: os.filter(o => ['paid', 'delivered'].includes(o.status)).reduce((s, o) => s + o.total, 0) };
    }));
    const c = db.customers.find(x => x.id === id);
    if (!c) return send(res, 404, { error: 'غير موجود' });
    if (m === 'PUT') { const b = await readBody(req); c.name = str(b.name, 80) || c.name; c.note = str(b.note, 500); save(); return send(res, 200, c); }
    if (m === 'DELETE') { db.customers = db.customers.filter(x => x.id !== id); save(); return send(res, 200, { ok: true }); }
  }
  send(res, 404, { error: 'Not found' });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'"
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    Object.entries(SEC).forEach(([k, v]) => res.setHeader(k, v));
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    if (rel === '/admin') rel = '/admin.html';
    const file = path.join(PUB, path.normalize(rel));
    if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, { error: 'خطأ في الخادم' }); }
}).listen(PORT, () => console.log(`Rex Store: http://localhost:${PORT}   |   الإدارة: http://localhost:${PORT}/admin`));
