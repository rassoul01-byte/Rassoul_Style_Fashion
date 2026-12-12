const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Échappe un texte avant de l'insérer dans du HTML. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

export function formatPrice(price) {
  if (price === null || price === undefined) return 'Prix sur demande';
  return `${Number(price).toLocaleString('fr-FR').replace(/ | /g, ' ')} FCFA`;
}

/** Garde uniquement les chiffres d'un numéro WhatsApp (format international sans +). */
export function cleanPhone(phone) {
  return String(phone ?? '').replace(/\D/g, '');
}

export function absoluteUrl(src) {
  try {
    return new URL(src, window.location.href).href;
  } catch {
    return src;
  }
}

export const storage = {
  get(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* stockage indisponible : le panier reste en mémoire */
    }
  },
};
