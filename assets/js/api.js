import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const BUCKET = 'produits';

export const CATEGORIES = [
  { id: 'homme', label: 'Homme' },
  { id: 'femme', label: 'Femme' },
  { id: 'bazin-wax', label: 'Bazin & Wax' },
  { id: 'enfants', label: 'Rassoul Kids' },
  { id: 'accessoires', label: 'Accessoires' },
];

export const DEFAULT_SETTINGS = {
  whatsapp: '221784200511',
  announcement: 'Livraison à Dakar en 24h · Régions en 3 à 4 jours',
  hero_eyebrow: 'Nouvelle collection · Dakar',
  hero_title: "L'élégance qui s'accroche à vous",
  hero_text: 'Boubous brodés, bazin riche et costumes africains, coupés à Dakar pour ceux qui portent le style comme une signature.',
  hero_image: null,
  email: 'tdiop5590@gmail.com',
  instagram: '',
  tiktok: '',
};

export const isDemo = !SUPABASE_URL || !SUPABASE_ANON_KEY;

let clientPromise = null;
export function getClient() {
  if (isDemo) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    );
  }
  return clientPromise;
}

export function categoryLabel(id) {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

/** Produits visibles, dans l'ordre choisi par le client. */
export async function fetchProducts({ includeHidden = false } = {}) {
  const supabase = await getClient();
  if (!supabase) {
    const res = await fetch('data/demo-products.json');
    const list = await res.json();
    return list.map((p, i) => ({ id: `demo-${i}`, ...p }));
  }
  let query = supabase.from('products').select('*').order('sort_order').order('created_at', { ascending: false });
  if (!includeHidden) query = query.eq('visible', true);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function fetchSettings() {
  const supabase = await getClient();
  if (!supabase) return { ...DEFAULT_SETTINGS };
  const { data, error } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_SETTINGS, ...(data ?? {}) };
}
