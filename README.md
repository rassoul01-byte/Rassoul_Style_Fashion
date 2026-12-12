# Rassoul Style — boutique en ligne

Site vitrine et catalogue de **Rassoul Style Fashion** (Dakar), avec un **espace admin** qui permet au propriétaire d'ajouter ses produits, ses photos et ses prix sans développeur.

- **Site public** : `index.html`. Catalogue filtrable, fiche produit avec choix du modèle, panier, commande envoyée sur WhatsApp.
- **Espace admin** : `/admin`. Connexion sécurisée, ajout, modification et masquage des produits, envoi de photos depuis le téléphone (compressées automatiquement), réglages du site (numéro WhatsApp, bandeau, page d'accueil, réseaux).
- **Stack** : HTML, CSS et JavaScript sans étape de build, plus [Supabase](https://supabase.com) (base de données, connexion et stockage des photos) et [Vercel](https://vercel.com) (hébergement). Les offres gratuites des deux suffisent pour ce volume.

## Structure

```
index.html              Site public
admin.html              Espace admin (/admin)
assets/css/             site.css, admin.css
assets/js/config.js     Clés Supabase (à remplir)
assets/js/api.js        Accès aux données (Supabase ou mode démo)
assets/js/site.js       Catalogue, fiche produit, panier, WhatsApp
assets/js/admin.js      Connexion, produits, photos, réglages
assets/img/             Logo et photo d'accueil par défaut
assets/catalogue/       Photos du catalogue d'origine (utilisées par le mode démo et l'import)
data/demo-products.json Catalogue d'origine (mode démo et import)
supabase/schema.sql     Tables, règles de sécurité, stockage
scripts/import-catalogue.mjs  Import du catalogue d'origine dans Supabase
```

## Tester en local (mode démo)

Tant que `assets/js/config.js` est vide, le site et l'admin tournent en **mode démo** avec le catalogue d'origine. Dans ce mode, rien n'est enregistré.

```bash
npx serve .        # ou : python3 -m http.server
```

Ouvrez `http://localhost:3000` pour le site et `http://localhost:3000/admin.html` pour l'admin (n'importe quel e-mail et mot de passe en mode démo).

## Mise en production (environ 20 minutes)

### 1. Supabase

1. Créez un projet sur [supabase.com](https://supabase.com) (région conseillée : *West EU*, la plus proche de Dakar).
2. **SQL Editor › New query** : collez tout le contenu de `supabase/schema.sql` et cliquez sur **Run**.
3. **Authentication › Sign In / Providers** : désactivez **Allow new users to sign up**. Seuls les comptes que vous créez pourront se connecter.
4. **Authentication › Users › Add user › Create new user** : saisissez l'e-mail et un mot de passe provisoire du client, et cochez *Auto Confirm User*.
5. Donnez-lui les droits d'admin : dans **SQL Editor**, lancez

   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'email-du-client@exemple.com';
   ```
6. **Authentication › URL Configuration** : mettez l'adresse du site (par exemple `https://rassoulstyle.vercel.app`) dans *Site URL*, et ajoutez `https://rassoulstyle.vercel.app/admin.html` dans *Redirect URLs*. C'est nécessaire pour le lien « Mot de passe oublié ».
7. **Project Settings › API** : copiez *Project URL* et la clé *anon public* dans `assets/js/config.js`.

> La clé `anon` peut être publique : les règles de `schema.sql` empêchent toute modification par quelqu'un qui n'est pas admin. **Ne mettez jamais la clé `service_role` dans le site.**

### 2. Importer le catalogue actuel (une fois)

> Déjà fait pour le projet Supabase `rassoul-style` : les 11 produits pointent vers les photos de `assets/catalogue/`, servies par le site lui-même. Les nouvelles photos ajoutées depuis l'admin vont dans le stockage Supabase. Le script ci-dessous ne sert que pour repartir d'un projet Supabase vide en y recopiant aussi les photos.

```bash
npm install
SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=eyJ... npm run import-catalogue
```

Le script envoie les 475 photos de `assets/catalogue/` dans le stockage Supabase et crée les 11 produits. Il peut être relancé sans créer de doublons.

### 3. Vercel

1. Sur [vercel.com](https://vercel.com) : **Add New › Project**, puis importez le dépôt GitHub.
2. *Framework Preset* : **Other**. Pas de commande de build, dossier de sortie : la racine.
3. **Deploy**. Chaque `git push` sur `main` redéploie le site automatiquement.
4. Domaine personnalisé (facultatif) : **Settings › Domains**.

## Sécurité

- Row Level Security activée sur toutes les tables. Les visiteurs ne lisent que les produits visibles et les réglages. Seuls les comptes listés dans `public.admins` peuvent écrire.
- Le stockage `produits` est en lecture publique. Seuls les admins peuvent y ajouter ou supprimer des fichiers, au format JPEG, PNG ou WebP, 5 Mo maximum.
- Les textes saisis dans l'admin sont échappés avant affichage (pas d'injection HTML).
- `/admin` n'est pas indexé par les moteurs de recherche (`robots.txt`, `noindex`).

## Modèle de données

| Champ | Rôle |
|---|---|
| `name`, `category` | Nom, et une catégorie parmi `homme`, `femme`, `bazin-wax`, `enfants`, `accessoires` |
| `price` | Prix en FCFA, ou `null` pour « Prix sur demande » |
| `images` | Liste d'URL. La première est la couverture, chacune est un modèle que le client final peut choisir |
| `badge` | `nouveau`, `promo` ou vide |
| `visible` | Masque le produit sans le supprimer |
| `sort_order` | Ordre d'affichage. Les valeurs négatives (« Mettre en tête ») passent en premier |

Le guide d'utilisation pour le client est dans [`GUIDE-CLIENT.md`](GUIDE-CLIENT.md).
