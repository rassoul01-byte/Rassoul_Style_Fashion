import { CATEGORIES, categoryLabel, fetchProducts, fetchSettings } from './api.js';
import { esc, formatPrice, cleanPhone, absoluteUrl, storage } from './utils.js';

const $ = (sel) => document.querySelector(sel);
const CART_KEY = 'rassoul-cart-v2';

const state = {
  products: [],
  settings: null,
  filter: 'tous',
  cart: storage.get(CART_KEY, []),
  current: null, // produit ouvert dans la fiche
  model: 0, // index du modèle (photo) choisi
};

/* ------------------------------------------------------------------ */
/* Réglages modifiables depuis l'admin                                 */
/* ------------------------------------------------------------------ */
function applySettings(s) {
  document.querySelectorAll('[data-setting]').forEach((el) => {
    const value = s[el.dataset.setting];
    if (value) el.textContent = value;
  });
  const phone = cleanPhone(s.whatsapp);
  document.querySelectorAll('[data-setting-link]').forEach((el) => {
    el.href = `https://wa.me/${phone}`;
    if (el.dataset.settingLink === 'phone') el.textContent = formatPhone(phone);
  });
  if (s.hero_image) $('#heroImage').src = s.hero_image;

  const links = [`<a href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener">${esc(formatPhone(phone))}</a>`];
  if (s.email) links.push(`<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>`);
  if (s.instagram) links.push(`<a href="${esc(socialUrl('instagram', s.instagram))}" target="_blank" rel="noopener">Instagram</a>`);
  if (s.tiktok) links.push(`<a href="${esc(socialUrl('tiktok', s.tiktok))}" target="_blank" rel="noopener">TikTok</a>`);
  links.push('Dakar, Sénégal');
  $('#footerContact').innerHTML = links.join(' · ');
}

function formatPhone(phone) {
  const m = phone.match(/^221(\d{2})(\d{3})(\d{2})(\d{2})$/);
  return m ? `+221 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : `+${phone}`;
}

function socialUrl(network, handle) {
  if (/^https?:\/\//.test(handle)) return handle;
  const user = handle.replace(/^@/, '');
  return network === 'instagram' ? `https://instagram.com/${user}` : `https://www.tiktok.com/@${user}`;
}

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */
function renderFilters() {
  const present = new Set(state.products.map((p) => p.category));
  const cats = [{ id: 'tous', label: 'Tout voir' }, ...CATEGORIES.filter((c) => present.has(c.id))];
  $('#filters').innerHTML = cats
    .map((c) => `<button class="chip" type="button" data-filter="${c.id}" aria-pressed="${c.id === state.filter}">${esc(c.label)}</button>`)
    .join('');
  $('#headerNav').innerHTML = CATEGORIES.filter((c) => present.has(c.id))
    .map((c) => `<button type="button" data-filter="${c.id}">${esc(c.label)}</button>`)
    .join('');
}

function setFilter(id, scroll = false) {
  state.filter = id;
  document.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === id)));
  renderGrid();
  if (scroll) $('#boutique').scrollIntoView({ behavior: 'smooth' });
}

function renderGrid() {
  const list = state.filter === 'tous' ? state.products : state.products.filter((p) => p.category === state.filter);
  $('#empty').hidden = list.length > 0;
  $('#grid').innerHTML = list
    .map((p) => {
      const img = p.images[0] ?? 'assets/img/logo.jpg';
      const models = p.images.length > 1 ? `<span>${p.images.length} modèles</span>` : '';
      const badge = p.badge ? `<span class="card-badge ${p.badge}">${p.badge === 'promo' ? 'Promo' : 'Nouveau'}</span>` : '';
      return `
        <article class="card">
          <div class="card-media">
            <button class="card-open" type="button" data-open="${esc(p.id)}" aria-label="Voir ${esc(p.name)}">
              <img src="${esc(img)}" alt="" loading="lazy" decoding="async">
            </button>
            ${badge}
            <button class="card-add" type="button" data-quick-add="${esc(p.id)}" aria-label="Ajouter ${esc(p.name)} au panier">+</button>
          </div>
          <div class="card-cat">${esc(categoryLabel(p.category))}</div>
          <h3><button type="button" data-open="${esc(p.id)}">${esc(p.name)}</button></h3>
          <div class="card-meta"><strong>${esc(formatPrice(p.price))}</strong>${models}</div>
        </article>`;
    })
    .join('');
}

function renderHeroThumbs() {
  const picks = state.products.filter((p) => p.images.length).slice(1, 3);
  $('#heroThumbs').innerHTML = picks
    .map((p) => `<button type="button" data-open="${esc(p.id)}" aria-label="Voir ${esc(p.name)}"><img src="${esc(p.images[0])}" alt=""></button>`)
    .join('');
}

/* ------------------------------------------------------------------ */
/* Fiche produit                                                       */
/* ------------------------------------------------------------------ */
const dialog = $('#productDialog');

function openProduct(id, model = 0) {
  const p = state.products.find((x) => String(x.id) === String(id));
  if (!p) return;
  state.current = p;
  $('#pdCat').textContent = categoryLabel(p.category);
  $('#pdName').textContent = p.name;
  $('#pdPrice').textContent = formatPrice(p.price);
  $('#pdDesc').textContent = p.description || '';
  const many = p.images.length > 1;
  $('#pdPrev').hidden = $('#pdNext').hidden = !many;
  $('#pdThumbs').hidden = !many;
  $('#pdThumbs').innerHTML = many
    ? p.images
        .map((src, i) => `<button type="button" data-model="${i}" aria-label="Modèle ${i + 1}"><img src="${esc(src)}" alt="" loading="lazy"></button>`)
        .join('')
    : '';
  showModel(model);
  if (!dialog.open) dialog.showModal();
}

function showModel(i) {
  const p = state.current;
  const n = p.images.length || 1;
  state.model = ((i % n) + n) % n;
  $('#pdImage').src = p.images[state.model] ?? 'assets/img/logo.jpg';
  $('#pdImage').alt = `${p.name}, modèle ${state.model + 1}`;
  $('#pdModel').textContent = p.images.length > 1 ? `Modèle ${state.model + 1} sur ${p.images.length}` : '';
  document.querySelectorAll('#pdThumbs button').forEach((b, idx) => {
    const active = idx === state.model;
    b.setAttribute('aria-current', String(active));
    if (active) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

/* ------------------------------------------------------------------ */
/* Panier                                                              */
/* ------------------------------------------------------------------ */
function addToCart(product, model = 0) {
  const key = `${product.id}:${model}`;
  const line = state.cart.find((l) => l.key === key);
  if (line) line.qty += 1;
  else
    state.cart.push({
      key,
      id: product.id,
      name: product.name,
      price: product.price,
      model: product.images.length > 1 ? model + 1 : null,
      image: product.images[model] ?? product.images[0] ?? null,
      qty: 1,
    });
  saveCart();
  toast(`${product.name} ajouté au panier`);
}

function saveCart() {
  storage.set(CART_KEY, state.cart);
  renderCart();
}

function renderCart() {
  const count = state.cart.reduce((s, l) => s + l.qty, 0);
  $('#cartCount').textContent = count;
  const total = state.cart.reduce((s, l) => s + (l.price ?? 0) * l.qty, 0);
  $('#cartTotal').textContent = formatPrice(total);
  $('#cartNote').hidden = !state.cart.some((l) => l.price === null);
  $('#checkout').disabled = state.cart.length === 0;

  if (!state.cart.length) {
    $('#cartItems').innerHTML = '<p class="cart-empty">Votre panier est vide.<br>Ajoutez une pièce Rassoul Style.</p>';
    return;
  }
  $('#cartItems').innerHTML = state.cart
    .map(
      (l) => `
      <div class="cart-item">
        <img src="${esc(l.image ?? 'assets/img/logo.jpg')}" alt="">
        <div>
          <h3>${esc(l.name)}</h3>
          ${l.model ? `<small>Modèle n° ${l.model}</small>` : ''}
          <div>
            <span class="qty">
              <button type="button" data-qty="-1" data-key="${esc(l.key)}" aria-label="Retirer un">−</button>
              <span>${l.qty}</span>
              <button type="button" data-qty="1" data-key="${esc(l.key)}" aria-label="Ajouter un">+</button>
            </span>
            <button class="cart-remove" type="button" data-remove="${esc(l.key)}">Retirer</button>
          </div>
        </div>
        <div class="cart-item-price">${l.price === null ? 'Sur demande' : esc(formatPrice(l.price * l.qty))}</div>
      </div>`
    )
    .join('');
}

let lastFocus = null;
function openCart() {
  lastFocus = document.activeElement;
  $('#cart').classList.add('open');
  $('#cart').setAttribute('aria-hidden', 'false');
  $('#scrim').hidden = false;
  $('#cartClose').focus();
}
function closeCart() {
  $('#cart').classList.remove('open');
  $('#cart').setAttribute('aria-hidden', 'true');
  $('#scrim').hidden = true;
  lastFocus?.focus?.();
}

function whatsappUrl(lines) {
  const phone = cleanPhone(state.settings?.whatsapp);
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function lineText(l) {
  const model = l.model ? ` (modèle n° ${l.model})` : '';
  const price = l.price === null ? 'prix sur demande' : formatPrice(l.price * l.qty);
  const photo = l.image ? `\n   Photo : ${absoluteUrl(l.image)}` : '';
  return `• ${l.qty} × ${l.name}${model} — ${price}${photo}`;
}

function checkout() {
  if (!state.cart.length) return;
  const total = state.cart.reduce((s, l) => s + (l.price ?? 0) * l.qty, 0);
  const lines = ['Bonjour Rassoul Style, je souhaite commander :', '', ...state.cart.map(lineText), '', `Sous-total : ${formatPrice(total)}`];
  if (state.cart.some((l) => l.price === null)) lines.push('(certaines pièces ont un prix sur demande)');
  window.open(whatsappUrl(lines), '_blank', 'noopener');
}

function orderCurrentModel() {
  const p = state.current;
  const line = {
    name: p.name,
    price: p.price,
    qty: 1,
    model: p.images.length > 1 ? state.model + 1 : null,
    image: p.images[state.model],
  };
  window.open(whatsappUrl(['Bonjour Rassoul Style, je suis intéressé(e) par :', '', lineText(line)]), '_blank', 'noopener');
}

let toastTimer;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ------------------------------------------------------------------ */
/* Événements                                                          */
/* ------------------------------------------------------------------ */
document.addEventListener('click', (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.filter) setFilter(t.dataset.filter, t.closest('#headerNav') !== null);
  else if (t.dataset.open) openProduct(t.dataset.open);
  else if (t.dataset.quickAdd) {
    const p = state.products.find((x) => String(x.id) === t.dataset.quickAdd);
    // Plusieurs modèles : on ouvre la fiche pour que le client choisisse.
    if (p.images.length > 1) openProduct(p.id);
    else addToCart(p, 0);
  } else if (t.dataset.model) showModel(Number(t.dataset.model));
  else if (t.dataset.qty) {
    const line = state.cart.find((l) => l.key === t.dataset.key);
    line.qty += Number(t.dataset.qty);
    if (line.qty <= 0) state.cart = state.cart.filter((l) => l !== line);
    saveCart();
  } else if (t.dataset.remove) {
    state.cart = state.cart.filter((l) => l.key !== t.dataset.remove);
    saveCart();
  } else if (t.hasAttribute('data-close')) dialog.close();
});

$('#pdPrev').addEventListener('click', () => showModel(state.model - 1));
$('#pdNext').addEventListener('click', () => showModel(state.model + 1));
$('#pdAdd').addEventListener('click', () => {
  addToCart(state.current, state.model);
  dialog.close();
  openCart();
});
$('#pdWhatsapp').addEventListener('click', orderCurrentModel);
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close(); // clic sur le fond
});
dialog.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') showModel(state.model - 1);
  if (e.key === 'ArrowRight') showModel(state.model + 1);
});

$('#cartOpen').addEventListener('click', openCart);
$('#cartClose').addEventListener('click', closeCart);
$('#scrim').addEventListener('click', closeCart);
$('#checkout').addEventListener('click', checkout);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#cart').classList.contains('open')) closeCart();
});

/* ------------------------------------------------------------------ */
/* Démarrage                                                           */
/* ------------------------------------------------------------------ */
async function init() {
  $('#year').textContent = new Date().getFullYear();
  $('#grid').innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton"></div>').join('');
  renderCart();
  try {
    const [settings, products] = await Promise.all([fetchSettings(), fetchProducts()]);
    state.settings = settings;
    state.products = products;
    applySettings(settings);
    renderFilters();
    renderGrid();
    renderHeroThumbs();
    // Garde le panier à jour si le client a changé un prix ou retiré un produit.
    state.cart = state.cart
      .map((l) => {
        const p = products.find((x) => String(x.id) === String(l.id));
        return p ? { ...l, name: p.name, price: p.price } : null;
      })
      .filter(Boolean);
    saveCart();
  } catch (err) {
    console.error(err);
    $('#grid').innerHTML = '';
    $('#empty').hidden = false;
    $('#empty').textContent = 'Le catalogue ne peut pas être chargé pour le moment. Écrivez-nous sur WhatsApp.';
  }
}

init();
