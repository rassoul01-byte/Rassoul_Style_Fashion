// Importe le catalogue actuel (data/demo-products.json + assets/catalogue/*.jpg)
// dans Supabase. À lancer UNE fois, depuis la racine du dépôt :
//
//   npm install @supabase/supabase-js
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=eyJ... node scripts/import-catalogue.mjs
//
// La clé « service_role » (Supabase › Project Settings › API) contourne la sécurité :
// ne la mettez JAMAIS dans le site ni dans le dépôt, seulement dans cette commande.
// Le script peut être relancé : les produits déjà présents (même nom) sont ignorés.

import { createClient } from '@supabase/supabase-js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requises.');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const BUCKET = 'produits';
const products = JSON.parse(await readFile('data/demo-products.json', 'utf8'));

const { data: existing, error: listError } = await supabase.from('products').select('name');
if (listError) throw listError;
const already = new Set(existing.map((p) => p.name));

for (const product of products) {
  if (already.has(product.name)) {
    console.log(`= ${product.name} : déjà importé`);
    continue;
  }
  const images = [];
  for (const localPath of product.images) {
    const objectPath = `catalogue/${path.basename(localPath)}`;
    const body = await readFile(localPath);
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(objectPath, body, { contentType: 'image/jpeg', upsert: true });
    if (error) throw new Error(`${objectPath} : ${error.message}`);
    images.push(supabase.storage.from(BUCKET).getPublicUrl(objectPath).data.publicUrl);
  }
  const { error } = await supabase.from('products').insert({
    name: product.name,
    category: product.category,
    price: product.price,
    badge: product.badge,
    description: product.description,
    images,
    visible: true,
    sort_order: product.sort_order,
  });
  if (error) throw error;
  console.log(`+ ${product.name} : ${images.length} photos`);
}
console.log('Import terminé.');
