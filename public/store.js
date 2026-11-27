'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (/^(https:\/\/|\/)/.test(u || '') ? esc(u) : '');
let D = null, cart = [], cat = 0;

const cur = () => D.settings.currency || '';
const money = n => `${Number(n).toLocaleString('en-US')} ${esc(cur())}`;

function toast(t) {
  const el = $('#toast'); el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2500);
}

async function load() {
  try { D = await (await fetch('/api/public')).json(); } catch { $('#products').innerHTML = '<p>تعذّر تحميل المتجر، حدّث الصفحة.</p>'; return; }
  const s = D.settings;
  document.title = `${s.storeName} | ${s.tagline}`;
  $('#brandName').textContent = s.storeName;
  $('#heroTag').textContent = s.heroTag;
  $('#heroTitle').textContent = s.heroTitle;
  $('#heroAccent').textContent = s.heroAccent;
  $('#sP').textContent = D.products.length;
  $('#sC').textContent = D.categories.length;
  $('#sW').textContent = D.portfolio.length;
  $('#heroText').textContent = s.heroText;
  $('#foot').textContent = `© ${new Date().getFullYear()} ${s.storeName}`;
  const links = [];
  if (s.whatsapp) links.push(`<a href="https://wa.me/${esc(s.whatsapp)}" rel="noopener">واتساب</a>`);
  if (/^https:\/\//.test(s.discord)) links.push(`<a href="${esc(s.discord)}" rel="noopener">ديسكورد</a>`);
  if (s.email) links.push(`<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>`);
  $('#contact').innerHTML = links.join(' &nbsp;|&nbsp; ');
  renderChips(); renderProducts(); renderWorks(); renderFaq();
}

function renderChips() {
  const all = [{ id: 0, name: 'الكل' }, ...D.categories];
  $('#chips').innerHTML = all.map(c => `<button class="chip ${c.id === cat ? 'on' : ''}" data-cat="${c.id}">${esc(c.name)}</button>`).join('');
}

function renderProducts() {
  const list = D.products.filter(p => !cat || p.category === cat);
  $('#products').innerHTML = list.length ? list.map(p => {
    const c = D.categories.find(x => x.id === p.category);
    const out = p.stock === 0;
    return `<article class="card">
      <div class="img">${safeUrl(p.image) ? `<img src="${safeUrl(p.image)}" alt="" loading="lazy">` : 'REX'}</div>
      <div class="body">
        <div class="row"><h3>${esc(p.name)}</h3>${c ? `<span class="tag">${esc(c.name)}</span>` : ''}</div>
        <p class="desc">${esc(p.desc).slice(0, 110)}</p>
        <div class="row"><span class="price">${money(p.price)}${p.oldPrice > p.price ? `<s>${money(p.oldPrice)}</s>` : ''}</span></div>
        <div class="row"><button class="btn ghost sm" data-view="${p.id}">التفاصيل</button>
        <button class="btn sm" data-add="${p.id}" ${out ? 'disabled' : ''}>${out ? 'نفدت الكمية' : 'أضف للسلة'}</button></div>
      </div></article>`;
  }).join('') : '<p style="color:var(--mut)">ما فيه منتجات في هذا التصنيف حالياً.</p>';
}

function renderWorks() {
  $('#works-grid').innerHTML = D.portfolio.length ? D.portfolio.map(w => `
    <article class="card"><div class="img">${safeUrl(w.image) ? `<img src="${safeUrl(w.image)}" alt="" loading="lazy">` : 'REX'}</div>
    <div class="body"><h3>${esc(w.title)}</h3><p class="desc">${esc(w.desc)}</p>
    ${safeUrl(w.link) ? `<a class="btn ghost sm" href="${safeUrl(w.link)}" rel="noopener" target="_blank">شاهد العمل</a>` : ''}</div></article>`).join('')
    : '<p style="color:var(--mut)">قريباً: أضف أعمالك من لوحة التحكم.</p>';
}

function renderFaq() {
  $('#faq-list').innerHTML = D.faq.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
}

/* ---- السلة ---- */
function addToCart(id) {
  const p = D.products.find(x => x.id === id); if (!p) return;
  const it = cart.find(x => x.id === id);
  const q = (it?.qty || 0) + 1;
  if (p.stock >= 0 && q > p.stock) return toast('وصلت للكمية المتاحة');
  it ? it.qty = q : cart.push({ id, qty: 1 });
  syncCart(); toast('تمت الإضافة للسلة');
}
const syncCart = () => { $('#cartN').textContent = cart.reduce((s, i) => s + i.qty, 0); };

function renderCart() {
  const rows = cart.map(i => ({ ...i, p: D.products.find(x => x.id === i.id) })).filter(r => r.p);
  const total = rows.reduce((s, r) => s + r.p.price * r.qty, 0);
  $('#cartBody').innerHTML = rows.length ? `<div class="tbl"><table><tbody>${rows.map(r => `
    <tr><td>${esc(r.p.name)}</td><td>${money(r.p.price)}</td>
    <td><button class="btn ghost sm" data-dec="${r.id}" aria-label="إنقاص">−</button> ${r.qty} <button class="btn ghost sm" data-add="${r.id}" data-keep aria-label="زيادة">+</button></td>
    <td><button class="btn danger sm" data-rm="${r.id}">حذف</button></td></tr>`).join('')}</tbody></table></div>
    <p class="price" style="margin:14px 0">الإجمالي: ${money(total)}</p>
    <button class="btn" id="toCheck">متابعة الطلب</button>`
    : '<p style="color:var(--mut)">السلة فارغة. أضف منتجاً من المتجر.</p>';
}

async function submitOrder(payload, errEl) {
  errEl.textContent = '';
  try {
    const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'تعذّر إرسال الطلب');
    window.open(d.whatsapp, '_blank', 'noopener');
    toast(`تم تسجيل طلبك ${d.code}`);
    return true;
  } catch (e) { errEl.textContent = e.message; return false; }
}

/* ---- الأحداث ---- */
document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if (!t) return;
  if (t.dataset.cat !== undefined) { cat = +t.dataset.cat; renderChips(); renderProducts(); }
  else if (t.dataset.add) { addToCart(+t.dataset.add); if ('keep' in t.dataset) renderCart(); }
  else if (t.dataset.dec) { const it = cart.find(x => x.id === +t.dataset.dec); if (it && --it.qty <= 0) cart = cart.filter(x => x !== it); syncCart(); renderCart(); }
  else if (t.dataset.rm) { cart = cart.filter(x => x.id !== +t.dataset.rm); syncCart(); renderCart(); }
  else if (t.dataset.view) {
    const p = D.products.find(x => x.id === +t.dataset.view);
    $('#prodBody').innerHTML = `<h2>${esc(p.name)}</h2>
      ${safeUrl(p.image) ? `<img src="${safeUrl(p.image)}" alt="" style="margin-bottom:10px">` : ''}
      <p style="color:var(--mut);white-space:pre-line">${esc(p.desc)}</p>
      ${p.features ? `<ul class="feat-list">${p.features.split('\n').filter(Boolean).map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      <p class="price" style="margin:12px 0">${money(p.price)}${p.oldPrice > p.price ? `<s>${money(p.oldPrice)}</s>` : ''}</p>
      <button class="btn" data-add="${p.id}" ${p.stock === 0 ? 'disabled' : ''}>أضف للسلة</button>`;
    $('#dProd').showModal();
  }
  else if (t.id === 'cartOpen') { renderCart(); $('#dCart').showModal(); }
  else if (t.id === 'toCheck') { $('#dCart').close(); $('#dCheck').showModal(); }
  else if ('close' in t.dataset) t.closest('dialog').close();
});

$('#checkForm').addEventListener('submit', async e => {
  e.preventDefault();
  const ok = await submitOrder({ type: 'cart', name: $('#kn').value, phone: $('#kp').value, note: $('#kt').value, items: cart }, $('#kerr'));
  if (ok) { cart = []; syncCart(); e.target.reset(); $('#dCheck').close(); load(); }
});

$('#customForm').addEventListener('submit', async e => {
  e.preventDefault();
  const ok = await submitOrder({ type: 'custom', name: $('#cn').value, phone: $('#cp').value, custom: { title: $('#ct').value, desc: $('#cd').value, budget: $('#cb').value } }, $('#cerr'));
  if (ok) e.target.reset();
});

load();
