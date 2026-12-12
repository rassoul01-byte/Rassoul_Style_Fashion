import { BUCKET, CATEGORIES, DEFAULT_SETTINGS, categoryLabel, getClient, isDemo } from './api.js';
import { esc, formatPrice, cleanPhone } from './utils.js';

const $ = (sel) => document.querySelector(sel);
const MAX_PHOTOS = 150;
const MAX_SIDE = 1600; // px : assez net pour le site, léger pour les connexions mobiles
const JPEG_QUALITY = 0.82;

/* ================================================================== */
/* Accès aux données : Supabase en production, mémoire en mode démo    */
/* ================================================================== */
function supabaseBackend(sb) {
  const publicPrefix = sb.storage.from(BUCKET).getPublicUrl('').data.publicUrl;
  const pathFromUrl = (url) => (url && url.startsWith(publicPrefix) ? decodeURIComponent(url.slice(publicPrefix.length)) : null);
  return {
    async session() {
      const { data } = await sb.auth.getSession();
      return data.session;
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    signOut: () => sb.auth.signOut(),
    async resetPassword(email) {
      const redirectTo = new URL('admin.html', window.location.href).href;
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
    },
    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw error;
    },
    onRecovery(cb) {
      sb.auth.onAuthStateChange((event) => event === 'PASSWORD_RECOVERY' && cb());
    },
    async isAdmin(session) {
      const { data, error } = await sb.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
    async listProducts() {
      const { data, error } = await sb.from('products').select('*').order('sort_order').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async saveProduct(p) {
      const row = { ...p };
      delete row.created_at;
      delete row.updated_at;
      const query = row.id ? sb.from('products').update(row).eq('id', row.id) : sb.from('products').insert(row);
      const { data, error } = await query.select().single();
      if (error) throw error;
      return data;
    },
    async deleteProduct(p) {
      const { error } = await sb.from('products').delete().eq('id', p.id);
      if (error) throw error;
    },
    async uploadPhoto(blob) {
      const path = `photos/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (error) throw error;
      return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    },
    async removePhotos(urls) {
      const paths = urls.map(pathFromUrl).filter(Boolean);
      if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    },
    async getSettings() {
      const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
      if (error) throw error;
      return { ...DEFAULT_SETTINGS, ...(data ?? {}) };
    },
    async saveSettings(s) {
      const { error } = await sb.from('settings').update(s).eq('id', 1);
      if (error) throw error;
    },
  };
}

function demoBackend() {
  let products = null;
  let settings = { ...DEFAULT_SETTINGS };
  let logged = false;
  return {
    session: async () => (logged ? { user: { id: 'demo' } } : null),
    signIn: async () => { logged = true; },
    signOut: async () => { logged = false; },
    resetPassword: async () => {},
    updatePassword: async () => {},
    onRecovery() {},
    isAdmin: async () => true,
    async listProducts() {
      if (!products) {
        const list = await (await fetch('data/demo-products.json')).json();
        products = list.map((p, i) => ({ id: `demo-${i}`, ...p }));
      }
      return structuredClone(products).sort((a, b) => a.sort_order - b.sort_order);
    },
    async saveProduct(p) {
      const saved = { ...p, id: p.id ?? `demo-${Date.now()}` };
      const i = products.findIndex((x) => x.id === saved.id);
      if (i >= 0) products[i] = saved;
      else products.push(saved);
      return structuredClone(saved);
    },
    async deleteProduct(p) { products = products.filter((x) => x.id !== p.id); },
    uploadPhoto: async (blob) => URL.createObjectURL(blob),
    removePhotos: async () => {},
    getSettings: async () => ({ ...settings }),
    async saveSettings(s) { settings = { ...settings, ...s }; },
  };
}

/* ================================================================== */
/* Utilitaires                                                         */
/* ================================================================== */
let api;
const state = { products: [], editing: null, photos: [], sessionUploads: [], settings: null, heroImage: null };

function show(view) {
  for (const id of ['viewLogin', 'viewRecovery', 'viewDenied', 'viewApp']) $(`#${id}`).hidden = id !== view;
}

let toastTimer;
function toast(message, error = false) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.toggle('error', error);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), error ? 5000 : 2600);
}

function frenchError(err) {
  const msg = String(err?.message ?? err);
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou mot de passe incorrect.';
  if (/Email not confirmed/i.test(msg)) return "Cet e-mail n'est pas encore confirmé.";
  if (/rate limit|too many/i.test(msg)) return 'Trop de tentatives. Réessayez dans quelques minutes.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Pas de connexion internet. Vérifiez le réseau et réessayez.';
  if (/row-level security|permission|not authorized/i.test(msg)) return "Ce compte n'a pas le droit de faire cette modification.";
  if (/exceeded the maximum allowed size|Payload too large/i.test(msg)) return 'Photo trop lourde (5 Mo maximum).';
  return `Une erreur est survenue : ${msg}`;
}

/** Réduit une photo de téléphone (souvent 4 à 10 Mo) à un JPEG d'environ 200 à 400 Ko. */
async function compressImage(file) {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} n'est pas une image.`);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`Impossible de lire ${file.name}. Essayez une photo au format JPEG ou PNG.`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // fond blanc pour les PNG transparents
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Compression impossible.'))), 'image/jpeg', JPEG_QUALITY)
  );
}

function parsePrice(value) {
  const digits = String(value).replace(/\D/g, '');
  return digits ? Number(digits) : null;
}

/* ================================================================== */
/* Connexion                                                           */
/* ================================================================== */
async function route() {
  const session = await api.session();
  if (!session) return show('viewLogin');
  let admin = false;
  try {
    admin = await api.isAdmin(session);
  } catch (err) {
    toast(frenchError(err), true);
  }
  if (!admin) return show('viewDenied');
  show('viewApp');
  await Promise.all([loadProducts(), loadSettings()]);
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  $('#loginError').textContent = '';
  try {
    await api.signIn($('#email').value.trim(), $('#password').value);
    await route();
  } catch (err) {
    $('#loginError').textContent = frenchError(err);
  } finally {
    btn.disabled = false;
  }
});

$('#forgot').addEventListener('click', async () => {
  const email = $('#email').value.trim();
  if (!email) {
    $('#loginError').textContent = "Saisissez d'abord votre e-mail, puis appuyez à nouveau sur « Mot de passe oublié ».";
    $('#email').focus();
    return;
  }
  try {
    await api.resetPassword(email);
    $('#loginError').textContent = '';
    toast('Un lien pour choisir un nouveau mot de passe vous a été envoyé par e-mail.');
  } catch (err) {
    $('#loginError').textContent = frenchError(err);
  }
});

$('#recoveryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api.updatePassword($('#newPassword').value);
    toast('Mot de passe enregistré.');
    history.replaceState(null, '', window.location.pathname);
    await route();
  } catch (err) {
    $('#recoveryError').textContent = frenchError(err);
  }
});

document.addEventListener('click', async (e) => {
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action === 'logout') {
    await api.signOut();
    show('viewLogin');
  } else if (action === 'close-editor') {
    closeEditor();
  }
});

/* ================================================================== */
/* Onglets                                                             */
/* ================================================================== */
document.querySelectorAll('[data-tab]').forEach((tab) =>
  tab.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach((t) => t.removeAttribute('aria-current'));
    tab.setAttribute('aria-current', 'page');
    $('#tabProducts').hidden = tab.dataset.tab !== 'products';
    $('#tabSettings').hidden = tab.dataset.tab !== 'settings';
  })
);

/* ================================================================== */
/* Liste des produits                                                  */
/* ================================================================== */
$('#catFilter').innerHTML =
  '<option value="">Toutes les catégories</option>' + CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('');
$('#pCategory').innerHTML = CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('');

async function loadProducts() {
  $('#productList').innerHTML = '<p class="muted">Chargement…</p>';
  try {
    state.products = await api.listProducts();
    renderList();
  } catch (err) {
    $('#productList').innerHTML = `<p class="form-error">${esc(frenchError(err))}</p>`;
  }
}

function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const cat = $('#catFilter').value;
  const list = state.products.filter((p) => (!cat || p.category === cat) && (!q || p.name.toLowerCase().includes(q)));
  const visible = state.products.filter((p) => p.visible).length;
  $('#productStats').textContent = `${state.products.length} produit${state.products.length > 1 ? 's' : ''} · ${visible} visible${visible > 1 ? 's' : ''} sur le site`;

  if (!list.length) {
    $('#productList').innerHTML = state.products.length
      ? '<div class="empty-state">Aucun produit ne correspond à la recherche.</div>'
      : '<div class="empty-state">Aucun produit pour le moment.<br>Appuyez sur « Ajouter un produit » pour commencer.</div>';
    return;
  }
  $('#productList').innerHTML = list
    .map((p) => {
      const photo = p.images[0] ? `<img src="${esc(p.images[0])}" alt="" loading="lazy">` : '<div class="no-photo"></div>';
      const pills = [
        !p.visible ? '<span class="pill pill-hidden">Masqué</span>' : '',
        p.badge ? `<span class="pill pill-${p.badge}">${p.badge === 'promo' ? 'Promo' : 'Nouveau'}</span>` : '',
      ].join('');
      const photos = `${p.images.length} photo${p.images.length > 1 ? 's' : ''}`;
      return `
        <article class="product-row">
          ${photo}
          <div>
            <h3>${esc(p.name)}${pills}</h3>
            <div class="meta">${esc(categoryLabel(p.category))} · ${esc(formatPrice(p.price))} · ${photos}</div>
          </div>
          <div class="actions">
            <button class="btn btn-ghost btn-small" type="button" data-toggle="${esc(p.id)}">${p.visible ? 'Masquer' : 'Afficher'}</button>
            <button class="btn btn-primary btn-small" type="button" data-edit="${esc(p.id)}">Modifier</button>
          </div>
        </article>`;
    })
    .join('');
}

$('#search').addEventListener('input', renderList);
$('#catFilter').addEventListener('change', renderList);

$('#productList').addEventListener('click', async (e) => {
  const edit = e.target.closest('[data-edit]');
  const toggle = e.target.closest('[data-toggle]');
  if (edit) openEditor(state.products.find((p) => String(p.id) === edit.dataset.edit));
  if (toggle) {
    const p = state.products.find((x) => String(x.id) === toggle.dataset.toggle);
    toggle.disabled = true;
    try {
      const saved = await api.saveProduct({ ...p, visible: !p.visible });
      Object.assign(p, saved);
      toast(saved.visible ? `« ${p.name} » est visible sur le site.` : `« ${p.name} » est masqué du site.`);
      renderList();
    } catch (err) {
      toast(frenchError(err), true);
      toggle.disabled = false;
    }
  }
});

/* ================================================================== */
/* Éditeur de produit                                                  */
/* ================================================================== */
const editor = $('#editor');
$('#newProduct').addEventListener('click', () => openEditor(null));

function openEditor(product) {
  state.editing = product;
  state.photos = product ? [...product.images] : [];
  state.sessionUploads = [];
  $('#editorTitle').textContent = product ? 'Modifier le produit' : 'Nouveau produit';
  $('#pName').value = product?.name ?? '';
  $('#pCategory').value = product?.category ?? CATEGORIES[0].id;
  $('#pOnRequest').checked = product ? product.price === null : false;
  $('#pPrice').value = product?.price != null ? product.price.toLocaleString('fr-FR').replace(/ | /g, ' ') : '';
  $('#pPrice').disabled = $('#pOnRequest').checked;
  document.querySelector(`input[name="badge"][value="${product?.badge ?? ''}"]`).checked = true;
  $('#pDescription').value = product?.description ?? '';
  $('#pVisible').checked = product?.visible ?? true;
  $('#pFeatured').checked = (product?.sort_order ?? 0) < 0;
  $('#deleteProduct').hidden = !product;
  $('#saveProduct').textContent = product ? 'Enregistrer' : 'Publier';
  $('#productError').textContent = '';
  $('#uploadStatus').textContent = '';
  renderPhotos();
  editor.showModal();
  if (!product) $('#pName').focus();
}

async function closeEditor() {
  // Photos envoyées pendant cette session mais jamais enregistrées : on les supprime.
  const orphans = state.sessionUploads.filter((u) => !(state.editing?.images ?? []).includes(u));
  state.sessionUploads = [];
  if (orphans.length) api.removePhotos(orphans).catch(() => {});
  editor.close();
}
editor.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeEditor();
});

$('#pOnRequest').addEventListener('change', () => {
  $('#pPrice').disabled = $('#pOnRequest').checked;
  if ($('#pOnRequest').checked) $('#pPrice').value = '';
});
$('#pPrice').addEventListener('input', () => {
  const n = parsePrice($('#pPrice').value);
  $('#pPrice').value = n === null ? '' : n.toLocaleString('fr-FR').replace(/ | /g, ' ');
});

function renderPhotos() {
  const items = state.photos
    .map(
      (url, i) => `
      <div class="photo">
        <img src="${esc(url)}" alt="Photo ${i + 1}" loading="lazy">
        ${i === 0 ? '<span class="cover">Couverture</span>' : ''}
        <div class="tools">
          <button type="button" data-photo-left="${i}" aria-label="Déplacer la photo ${i + 1} vers la gauche" ${i === 0 ? 'disabled' : ''}>←</button>
          <button type="button" data-photo-remove="${i}" aria-label="Supprimer la photo ${i + 1}">✕</button>
          <button type="button" data-photo-right="${i}" aria-label="Déplacer la photo ${i + 1} vers la droite" ${i === state.photos.length - 1 ? 'disabled' : ''}>→</button>
        </div>
      </div>`
    )
    .join('');
  const add =
    state.photos.length < MAX_PHOTOS
      ? `<label class="photo-add">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          Ajouter des photos
          <input type="file" accept="image/*" multiple class="sr-only" id="photoInput">
        </label>`
      : '';
  $('#photoGrid').innerHTML = items + add;
}

$('#photoGrid').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const move = (from, to) => {
    const [x] = state.photos.splice(from, 1);
    state.photos.splice(to, 0, x);
  };
  if (b.dataset.photoLeft) move(+b.dataset.photoLeft, +b.dataset.photoLeft - 1);
  if (b.dataset.photoRight) move(+b.dataset.photoRight, +b.dataset.photoRight + 1);
  if (b.dataset.photoRemove) state.photos.splice(+b.dataset.photoRemove, 1);
  renderPhotos();
});

$('#photoGrid').addEventListener('change', async (e) => {
  if (e.target.id !== 'photoInput') return;
  const files = [...e.target.files].slice(0, MAX_PHOTOS - state.photos.length);
  const status = $('#uploadStatus');
  const save = $('#saveProduct');
  save.disabled = true;
  let done = 0;
  const failures = [];
  for (const file of files) {
    status.textContent = `Envoi des photos… ${done + 1} sur ${files.length}`;
    try {
      const blob = await compressImage(file);
      const url = await api.uploadPhoto(blob);
      state.photos.push(url);
      state.sessionUploads.push(url);
      renderPhotos();
    } catch (err) {
      failures.push(err.message?.startsWith('Impossible') || err.message?.includes("n'est pas") ? err.message : frenchError(err));
    }
    done += 1;
  }
  save.disabled = false;
  status.textContent = failures.length
    ? `${done - failures.length} photo(s) ajoutée(s). ${failures.join(' ')}`
    : `${done} photo${done > 1 ? 's' : ''} ajoutée${done > 1 ? 's' : ''}. N'oubliez pas d'enregistrer.`;
});

$('#productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = $('#productError');
  error.textContent = '';
  const name = $('#pName').value.trim();
  const onRequest = $('#pOnRequest').checked;
  const price = onRequest ? null : parsePrice($('#pPrice').value);
  if (!name) return (error.textContent = 'Donnez un nom au produit.');
  if (!onRequest && price === null) return (error.textContent = 'Indiquez un prix, ou cochez « Prix sur demande ».');
  if (!state.photos.length) return (error.textContent = 'Ajoutez au moins une photo.');

  const before = state.editing;
  const featured = $('#pFeatured').checked;
  let sortOrder = before?.sort_order ?? 0;
  if (featured && sortOrder >= 0) sortOrder = -Math.floor(Date.now() / 1000);
  if (!featured && sortOrder < 0) sortOrder = 0;

  const product = {
    ...(before?.id ? { id: before.id } : {}),
    name,
    category: $('#pCategory').value,
    price,
    badge: document.querySelector('input[name="badge"]:checked').value || null,
    description: $('#pDescription').value.trim(),
    images: state.photos,
    visible: $('#pVisible').checked,
    sort_order: sortOrder,
  };

  const btn = $('#saveProduct');
  btn.disabled = true;
  btn.textContent = 'Enregistrement…';
  try {
    const saved = await api.saveProduct(product);
    const removed = (before?.images ?? []).filter((u) => !saved.images.includes(u));
    if (removed.length) api.removePhotos(removed).catch(() => {});
    state.sessionUploads = [];
    state.editing = saved;
    editor.close();
    toast(before ? 'Modifications enregistrées.' : 'Produit publié sur le site.');
    await loadProducts();
  } catch (err) {
    error.textContent = frenchError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = before ? 'Enregistrer' : 'Publier';
  }
});

$('#deleteProduct').addEventListener('click', async () => {
  const p = state.editing;
  if (!p) return;
  if (!window.confirm(`Supprimer définitivement « ${p.name} » et ses ${p.images.length} photo(s) ?\n\nPour le retirer temporairement, utilisez plutôt « Masquer ».`)) return;
  try {
    await api.deleteProduct(p);
    api.removePhotos([...p.images, ...state.sessionUploads]).catch(() => {});
    state.sessionUploads = [];
    editor.close();
    toast('Produit supprimé.');
    await loadProducts();
  } catch (err) {
    $('#productError').textContent = frenchError(err);
  }
});

/* ================================================================== */
/* Réglages                                                            */
/* ================================================================== */
const SETTING_FIELDS = ['whatsapp', 'announcement', 'hero_eyebrow', 'hero_title', 'hero_text', 'email', 'instagram', 'tiktok'];

async function loadSettings() {
  try {
    state.settings = await api.getSettings();
    const form = $('#settingsForm');
    for (const f of SETTING_FIELDS) form.elements[f].value = state.settings[f] ?? '';
    state.heroImage = state.settings.hero_image;
    $('#sHeroPreview').src = state.heroImage || 'assets/img/hero.jpg';
  } catch (err) {
    toast(frenchError(err), true);
  }
}

$('#sHeroFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    toast('Envoi de la photo…');
    state.heroImage = await api.uploadPhoto(await compressImage(file));
    $('#sHeroPreview').src = state.heroImage;
    toast("Photo prête. Appuyez sur « Enregistrer les réglages » pour l'afficher sur le site.");
  } catch (err) {
    toast(err.message?.startsWith('Impossible') ? err.message : frenchError(err), true);
  }
  e.target.value = '';
});

$('#sHeroReset').addEventListener('click', () => {
  state.heroImage = null;
  $('#sHeroPreview').src = 'assets/img/hero.jpg';
});

$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const values = Object.fromEntries(SETTING_FIELDS.map((f) => [f, form.elements[f].value.trim()]));
  values.whatsapp = cleanPhone(values.whatsapp);
  if (values.whatsapp.length < 8) return toast("Le numéro WhatsApp semble incomplet. N'oubliez pas l'indicatif (221 pour le Sénégal).", true);
  values.hero_image = state.heroImage || null;
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const oldHero = state.settings.hero_image;
    await api.saveSettings(values);
    if (oldHero && oldHero !== values.hero_image) api.removePhotos([oldHero]).catch(() => {});
    state.settings = { ...state.settings, ...values };
    form.elements.whatsapp.value = values.whatsapp;
    toast('Réglages enregistrés. Le site est à jour.');
  } catch (err) {
    toast(frenchError(err), true);
  } finally {
    btn.disabled = false;
  }
});

/* ================================================================== */
/* Démarrage                                                           */
/* ================================================================== */
async function init() {
  if (isDemo) {
    api = demoBackend();
    $('#demoBanner').hidden = false;
  } else {
    api = supabaseBackend(await getClient());
    api.onRecovery(() => show('viewRecovery'));
    if (window.location.hash.includes('type=recovery')) return show('viewRecovery');
  }
  await route();
}

init().catch((err) => {
  show('viewLogin');
  $('#loginError').textContent = frenchError(err);
});
