'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ST = { new: 'جديد', processing: 'قيد التنفيذ', paid: 'مدفوع', delivered: 'تم التسليم', cancelled: 'ملغي' };
const fmtDate = d => new Date(d).toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' });
let cats = [], settings = {}, tab = 'dashboard';

function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2200); }

async function api(method, url, body) {
  const r = await fetch('/api/admin/' + url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== 'login') { showLogin(); throw new Error('انتهت الجلسة'); }
  if (!r.ok) throw new Error(d.error || 'خطأ');
  return d;
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

/* ---------- تسجيل الدخول ---------- */
function showLogin() {
  $('#app').innerHTML = `<div class="login"><form class="form" id="lf"><img src="/logo.png" alt="">
    <h2 style="text-align:center">لوحة تحكم Rex</h2>
    <label for="u">المستخدم</label><input id="u" autocomplete="username" required>
    <label for="p">كلمة المرور</label><input id="p" type="password" autocomplete="current-password" required>
    <div class="err" id="le"></div><button class="btn" style="width:100%">دخول</button></form></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', 'login', { user: $('#u').value, pass: $('#p').value }); boot(); }
    catch (err) { $('#le').textContent = err.message; }
  };
}

/* ---------- الهيكل ---------- */
const TABS = [['dashboard', 'الإحصائيات'], ['orders', 'الطلبات'], ['products', 'المنتجات'], ['categories', 'التصنيفات'], ['customers', 'العملاء'], ['portfolio', 'الأعمال'], ['faq', 'الأسئلة'], ['settings', 'الإعدادات']];
function shell() {
  $('#app').innerHTML = `<div class="adm"><aside class="side"><div class="brand"><img src="/logo.png" alt="" width="32"> Rex Admin</div>
    ${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}
    <button id="out" style="margin-top:auto">تسجيل الخروج</button><a class="btn ghost sm" href="/" target="_blank" style="text-align:center">عرض المتجر</a></aside>
    <main class="main" id="main"></main></div>`;
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; shell(); render(); });
  $('#out').onclick = async () => { await api('POST', 'logout', {}).catch(() => {}); showLogin(); };
}
const render = guard(async () => {
  cats = await api('GET', 'categories');
  const v = VIEWS[tab]; $('#main').innerHTML = '<p>جارٍ التحميل…</p>';
  await v();
});

/* ---------- الإحصائيات ---------- */
async function dashboard() {
  const s = await api('GET', 'stats'); settings = await api('GET', 'settings');
  const max = Math.max(1, ...s.days.map(d => d.orders));
  $('#main').innerHTML = `<h1>الإحصائيات</h1><div class="stats">
    <div class="stat"><b>${s.revenue.toLocaleString('en-US')} ${esc(settings.currency)}</b><span>المبيعات (مدفوع + مسلّم)</span></div>
    <div class="stat"><b>${s.orders}</b><span>كل الطلبات</span></div>
    <div class="stat"><b>${s.newOrders}</b><span>طلبات جديدة</span></div>
    <div class="stat"><b>${s.customers}</b><span>العملاء</span></div>
    <div class="stat"><b>${s.products}</b><span>المنتجات</span></div></div>
    <h3 style="margin-bottom:8px">الطلبات آخر 7 أيام</h3>
    <div class="bars" style="margin-bottom:34px">${s.days.map(d => `<div style="height:${Math.max(2, d.orders / max * 100)}%" title="${d.orders} طلب"><span>${d.date.slice(5)}</span></div>`).join('')}</div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
    <div class="card"><div class="body"><h3>حسب الحالة</h3>${s.byStatus.map(x => `<div class="row"><span class="st ${x.status}">${ST[x.status]}</span><b>${x.n}</b></div>`).join('')}</div></div>
    <div class="card"><div class="body"><h3>الأكثر مبيعاً</h3>${s.top.length ? s.top.map(x => `<div class="row"><span>${esc(x.name)}</span><b>${x.qty}</b></div>`).join('') : '<p style="color:var(--mut)">لا توجد مبيعات مكتملة بعد.</p>'}</div></div></div>`;
}

/* ---------- جداول CRUD العامة ---------- */
const catName = id => (cats.find(c => c.id === id) || {}).name || '—';
const CRUD = {
  products: { title: 'المنتجات', add: 'منتج جديد',
    cols: [['name', 'الاسم'], ['price', 'السعر'], ['stock', 'المخزون', v => v < 0 ? 'غير محدود' : v], ['category', 'التصنيف', catName], ['active', 'الحالة', v => v ? 'ظاهر' : 'مخفي']],
    fields: () => [['name', 'الاسم', 'text'], ['category', 'التصنيف', 'select', cats.map(c => [c.id, c.name])], ['price', 'السعر', 'number'], ['oldPrice', 'السعر قبل الخصم (0 = بدون)', 'number'],
      ['stock', 'المخزون (-1 = غير محدود)', 'number'], ['image', 'رابط الصورة (https://…)', 'text'], ['desc', 'الوصف', 'textarea'], ['features', 'المميزات (كل سطر ميزة)', 'textarea'], ['active', 'ظاهر في المتجر', 'check']],
    blank: { price: 0, oldPrice: 0, stock: -1, active: true } },
  categories: { title: 'التصنيفات', add: 'تصنيف جديد', cols: [['name', 'الاسم']], fields: () => [['name', 'الاسم', 'text']], blank: {} },
  portfolio: { title: 'الأعمال', add: 'عمل جديد', cols: [['title', 'العنوان'], ['link', 'الرابط']], fields: () => [['title', 'العنوان', 'text'], ['desc', 'الوصف', 'textarea'], ['image', 'رابط الصورة (https://…)', 'text'], ['link', 'رابط العمل', 'text']], blank: {} },
  faq: { title: 'الأسئلة الشائعة', add: 'سؤال جديد', cols: [['q', 'السؤال'], ['a', 'الجواب']], fields: () => [['q', 'السؤال', 'text'], ['a', 'الجواب', 'textarea']], blank: {} }
};

function field([k, l, t, opts], v) {
  const id = 'f_' + k;
  if (t === 'check') return `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="${id}" style="width:auto" ${v ? 'checked' : ''}> ${l}</label>`;
  if (t === 'textarea') return `<label for="${id}">${l}</label><textarea id="${id}">${esc(v)}</textarea>`;
  if (t === 'select') return `<label for="${id}">${l}</label><select id="${id}">${opts.map(([o, n]) => `<option value="${o}" ${o === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  return `<label for="${id}">${l}</label><input id="${id}" type="${t}" value="${esc(v)}" ${t === 'number' ? 'step="any"' : ''}>`;
}

function openForm(title, fields, values, onSave) {
  const d = $('#dlg');
  d.innerHTML = `<button class="x" id="dx" aria-label="إغلاق">×</button><h2>${title}</h2><form id="df">${fields.map(f => field(f, values[f[0]])).join('')}
    <div class="err" id="de"></div><div class="bar" style="margin-top:14px"><button class="btn">حفظ</button><button type="button" class="btn ghost" id="dc">إلغاء</button></div></form>`;
  $('#dx').onclick = $('#dc').onclick = () => d.close();
  $('#df').onsubmit = async e => {
    e.preventDefault();
    const o = {};
    fields.forEach(([k, , t]) => { const el = $('#f_' + k); o[k] = t === 'check' ? el.checked : t === 'select' ? Number(el.value) : el.value; });
    try { await onSave(o); d.close(); } catch (err) { $('#de').textContent = err.message; }
  };
  d.showModal();
}

function crud(name) {
  return async () => {
    const C = CRUD[name]; const rows = await api('GET', name);
    $('#main').innerHTML = `<h1>${C.title}</h1><div class="bar"><button class="btn" id="add">${C.add}</button></div>
      <div class="tbl"><table><thead><tr>${C.cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>
      ${rows.length ? rows.map(r => `<tr>${C.cols.map(([k, , f]) => `<td>${esc(f ? f(r[k]) : String(r[k] ?? '').slice(0, 70))}</td>`).join('')}
      <td style="white-space:nowrap"><button class="btn ghost sm" data-e="${r.id}">تعديل</button> <button class="btn danger sm" data-d="${r.id}">حذف</button></td></tr>`).join('')
        : `<tr><td colspan="${C.cols.length + 1}" style="color:var(--mut)">لا يوجد شيء بعد. اضغط «${C.add}».</td></tr>`}</tbody></table></div>`;
    $('#add').onclick = () => openForm(C.add, C.fields(), { ...C.blank, category: cats[0]?.id }, async o => { await api('POST', name, o); render(); toast('تمت الإضافة'); });
    document.querySelectorAll('[data-e]').forEach(b => b.onclick = () => {
      const r = rows.find(x => x.id === +b.dataset.e);
      openForm('تعديل', C.fields(), r, async o => { await api('PUT', `${name}/${r.id}`, o); render(); toast('تم الحفظ'); });
    });
    document.querySelectorAll('[data-d]').forEach(b => b.onclick = guard(async () => {
      if (!confirm('تأكيد الحذف؟')) return;
      await api('DELETE', `${name}/${b.dataset.d}`); render(); toast('تم الحذف');
    }));
  };
}

/* ---------- الطلبات ---------- */
let orderFilter = '';
async function orders() {
  settings = await api('GET', 'settings');
  const all = await api('GET', 'orders'); const rows = all.filter(o => !orderFilter || o.status === orderFilter);
  $('#main').innerHTML = `<h1>الطلبات</h1><div class="bar"><select id="flt" style="width:auto"><option value="">كل الحالات</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === orderFilter ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="tbl"><table><thead><tr><th>الرقم</th><th>العميل</th><th>التفاصيل</th><th>الإجمالي</th><th>التاريخ</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${rows.length ? rows.map(o => `<tr><td>${esc(o.code)}</td><td>${esc(o.customerName)}<br><a href="https://wa.me/${esc(o.phone)}" target="_blank" rel="noopener" style="color:var(--mut)">${esc(o.phone)}</a></td>
    <td>${o.items.map(i => `${esc(i.name)} × ${i.qty}`).join('<br>')}${o.custom ? `<b>طلب خاص:</b> ${esc(o.custom.title)}<br><span style="color:var(--mut)">${esc(o.custom.desc)}${o.custom.budget ? ' — ' + esc(o.custom.budget) : ''}</span>` : ''}${o.note ? `<br><i style="color:var(--mut)">${esc(o.note)}</i>` : ''}</td>
    <td>${o.total} ${esc(settings.currency)}</td><td>${fmtDate(o.createdAt)}</td>
    <td><select data-s="${o.id}" style="width:auto">${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
    <td><button class="btn danger sm" data-d="${o.id}">حذف</button></td></tr>`).join('') : '<tr><td colspan="7" style="color:var(--mut)">لا توجد طلبات.</td></tr>'}</tbody></table></div>`;
  $('#flt').onchange = e => { orderFilter = e.target.value; render(); };
  document.querySelectorAll('[data-s]').forEach(s => s.onchange = guard(async () => { await api('PUT', `orders/${s.dataset.s}`, { status: s.value }); toast('تم تحديث الحالة'); }));
  document.querySelectorAll('[data-d]').forEach(b => b.onclick = guard(async () => { if (!confirm('حذف الطلب نهائياً؟')) return; await api('DELETE', `orders/${b.dataset.d}`); render(); }));
}

/* ---------- العملاء ---------- */
async function customers() {
  const rows = await api('GET', 'customers');
  $('#main').innerHTML = `<h1>العملاء</h1><div class="tbl"><table><thead><tr><th>الاسم</th><th>الجوال</th><th>الطلبات</th><th>المشتريات</th><th>ملاحظة</th><th></th></tr></thead><tbody>
    ${rows.length ? rows.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${c.orders}</td><td>${c.spent}</td><td>${esc(c.note)}</td>
    <td style="white-space:nowrap"><button class="btn ghost sm" data-e="${c.id}">تعديل</button> <button class="btn danger sm" data-d="${c.id}">حذف</button></td></tr>`).join('') : '<tr><td colspan="6" style="color:var(--mut)">يظهر العملاء هنا بعد أول طلب.</td></tr>'}</tbody></table></div>`;
  document.querySelectorAll('[data-e]').forEach(b => b.onclick = () => {
    const c = rows.find(x => x.id === +b.dataset.e);
    openForm('تعديل عميل', [['name', 'الاسم', 'text'], ['note', 'ملاحظة', 'textarea']], c, async o => { await api('PUT', `customers/${c.id}`, o); render(); });
  });
  document.querySelectorAll('[data-d]').forEach(b => b.onclick = guard(async () => { if (!confirm('حذف العميل؟ (طلباته تبقى محفوظة)')) return; await api('DELETE', `customers/${b.dataset.d}`); render(); }));
}

/* ---------- الإعدادات ---------- */
async function settingsView() {
  const s = await api('GET', 'settings');
  const L = { storeName: 'اسم المتجر', tagline: 'الوصف القصير', heroTag: 'الجملة الصغيرة فوق العنوان', heroTitle: 'عنوان الواجهة (السطر الأبيض)', heroAccent: 'السطر الأزرق', heroText: 'نص الواجهة', whatsapp: 'رقم واتساب (بصيغة دولية بدون +)', email: 'البريد', discord: 'رابط ديسكورد (https://…)', currency: 'العملة' };
  $('#main').innerHTML = `<h1>الإعدادات</h1><form class="form" id="sf">${Object.keys(L).map(k => `<label for="s_${k}">${L[k]}</label><input id="s_${k}" value="${esc(s[k])}">`).join('')}
    <div class="bar" style="margin-top:14px"><button class="btn">حفظ الإعدادات</button></div></form>
    <h2 style="margin:28px 0 8px">تغيير كلمة المرور</h2><form class="form" id="pf">
    <label for="pc">الحالية</label><input id="pc" type="password" autocomplete="current-password" required>
    <label for="pn">الجديدة (8 خانات على الأقل)</label><input id="pn" type="password" autocomplete="new-password" minlength="8" required>
    <div class="err" id="pe"></div><button class="btn">تغيير</button></form>
    <h2 style="margin:28px 0 8px">النسخة الاحتياطية</h2><a class="btn" href="/api/admin/backup" download>تنزيل نسخة احتياطية (JSON)</a>
    <p style="color:var(--mut);margin-top:8px">تحتوي المنتجات والطلبات والعملاء والإعدادات. لا تحتوي كلمة المرور.</p>`;
  $('#sf').onsubmit = guard(async e => { e.preventDefault(); const o = {}; Object.keys(L).forEach(k => o[k] = $('#s_' + k).value); await api('PUT', 'settings', o); toast('تم حفظ الإعدادات'); });
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', 'password', { current: $('#pc').value, next: $('#pn').value }); toast('تم التغيير، سجّل الدخول من جديد'); showLogin(); }
    catch (err) { $('#pe').textContent = err.message; }
  };
}

const VIEWS = { dashboard, orders, customers, settings: settingsView, products: crud('products'), categories: crud('categories'), portfolio: crud('portfolio'), faq: crud('faq') };

async function boot() {
  try { await api('GET', 'me'); shell(); render(); } catch { showLogin(); }
}
boot();
