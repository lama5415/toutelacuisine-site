// Recettes envoyées par les visiteurs depuis /app/, gardées dans Netlify Blobs
// jusqu'à leur relecture dans /moderation/. C'est le navigateur du relecteur qui
// publie (commit GitHub), puis demande ici le retrait de la file.
// Clés : « attente|identifiant » (texte), « photo|identifiant » (photo du plat)
// et « photo|identifiant|2-1 » (étape 2, première photo).
import { getStore } from "@netlify/blobs";
import { LIEN, json, nettoyer, nomStore, nouvelId, refusModerateur } from "../lib/commun.mjs";

const ID = /^\d{17}-[a-f0-9]{8}$/;
const PHOTO = /^\d{17}-[a-f0-9]{8}(?:\|\d{1,2}-\d{1,2})?$/;
const MAX_ATTENTE = 100;
const MAX_PHOTOS = 3_200_000; // toutes ensemble
const CATEGORIES = ["plat-principal", "dessert", "entree", "accompagnement", "aperitif", "cocktail", "sauce"];
const DIFFICULTES = ["Facile", "Moyen", "Difficile"];
const BUDGETS = ["Bon Marché", "Moyen", "Cher"];

const ligne = (v) => nettoyer(v).replace(/\s+/g, " ");
const liste = (v) => (Array.isArray(v) ? v.slice(0, 100).map(ligne).filter(Boolean) : []);
const minutes = (n) => (n >= 60 && n % 60 ? `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")}` : n >= 60 ? `${n / 60} heure${n > 60 ? "s" : ""}` : n ? `${n} minutes` : "");

// Recettes reçues par le premier formulaire (décembre 2026), encore en attente.
const moderniser = (r) => (!r?.titre ? r : {
  title: r.titre, category: r.categorie, difficulty: r.difficulte, cost: r.budget, prep_time: minutes(r.preparation), cook_time: minutes(r.cuisson),
  serves: `${r.personnes} personne${r.personnes > 1 ? "s" : ""}`, tags: [], author: r.nom, ingredients: r.ingredients,
  steps: r.etapes.map((text) => ({ text, photos: 0 })), tips: r.astuce ? [r.astuce] : [], wine_pairing: "", mainPhoto: r.photo, date: r.date,
});

function verifier(corps) {
  const etapes = Array.isArray(corps.steps) ? corps.steps.slice(0, 100) : [];
  const r = {
    title: ligne(corps.title), category: corps.category, difficulty: corps.difficulty, cost: corps.cost,
    prep_time: ligne(corps.prep_time), cook_time: ligne(corps.cook_time), serves: ligne(corps.serves),
    tags: liste(corps.tags), author: ligne(corps.author), ingredients: liste(corps.ingredients),
    steps: etapes.map((e) => ({ text: nettoyer(e?.text), photos: Array.isArray(e?.photos) ? e.photos.length : 0 })),
    tips: liste(corps.tips), wine_pairing: ligne(corps.wine_pairing), mainPhoto: Boolean(corps.mainPhoto),
  };
  const trop = (l, nombre, taille) => l.length > nombre || l.some((x) => x.length > taille);
  const textes = [r.title, r.prep_time, r.cook_time, r.serves, r.author, r.wine_pairing, ...r.tags, ...r.ingredients, ...r.tips, ...r.steps.map((s) => s.text)];
  const erreur =
    r.title.length < 3 || r.title.length > 100 || !/[a-z0-9]/i.test(r.title.normalize("NFD")) ? "Indiquez le nom de la recette (3 à 100 caractères)."
    : !CATEGORIES.includes(r.category) ? "Choisissez une catégorie."
    : !DIFFICULTES.includes(r.difficulty) ? "Choisissez une difficulté."
    : !BUDGETS.includes(r.cost) ? "Choisissez un coût."
    : trop([r.prep_time, r.cook_time, r.serves], 3, 40) ? "Les temps et le nombre de personnes doivent être courts (40 caractères maximum)."
    : trop(r.tags, 10, 30) ? "Mettez 10 tags au maximum, de 30 caractères chacun."
    : !r.ingredients.length || trop(r.ingredients, 50, 200) ? "Mettez de 1 à 50 ingrédients, de 200 caractères chacun au maximum."
    : !r.steps.length || r.steps.some((s) => !s.text) || trop(r.steps.map((s) => s.text), 40, 1500) ? "Mettez de 1 à 40 étapes, avec un texte de 1500 caractères au maximum pour chacune."
    : trop(r.tips, 10, 500) || r.wine_pairing.length > 200 ? "Les astuces ou l'accord mets-vin sont trop longs."
    : r.author.length < 2 || r.author.length > 40 ? "Indiquez un prénom ou un pseudo (2 à 40 caractères)."
    : textes.some((v) => LIEN.test(v)) ? "Les liens ne sont pas acceptés dans les recettes."
    : corps.accord !== true ? "Cochez la case d'accord pour envoyer votre recette."
    : null;
  return { r, erreur };
}

// Photos reçues en base64 → [[suffixe de clé, octets]], ou null si l'une n'est pas un JPEG.
function lirePhotos(corps) {
  const recues = [["", corps.mainPhoto || null], ...corps.steps.flatMap((e, i) => (Array.isArray(e.photos) ? e.photos : []).map((p, j) => [`|${i + 1}-${j + 1}`, p]))]
    .filter(([suffixe, p]) => suffixe || p);
  if (recues.length > 60) return null;
  const photos = recues.map(([suffixe, p]) => [suffixe, Buffer.from(typeof p === "string" ? p : "", "base64")]);
  return photos.every(([, octets]) => octets.subarray(0, 3).toString("hex") === "ffd8ff") ? photos : null;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const store = getStore({ name: nomStore("recettes", context), consistency: "strong" });
  if (req.method !== "GET" && req.method !== "POST") return json({ erreur: "méthode non autorisée" }, 405);
  const moderation = url.searchParams.has("moderation");
  const refus = moderation || req.method === "GET" ? await refusModerateur(req) : null;
  if (refus) return refus;

  if (req.method === "GET") {
    const demande = url.searchParams.get("photo");
    if (demande !== null) {
      const image = PHOTO.test(demande) ? await store.get(`photo|${demande}`, { type: "arrayBuffer" }) : null;
      return image
        ? new Response(image, { headers: { "content-type": "image/jpeg", "cache-control": "no-store", "x-content-type-options": "nosniff" } })
        : json({ erreur: "photo introuvable" }, 404);
    }
    const { blobs } = await store.list({ prefix: "attente|" });
    const liste = await Promise.all(blobs.map(async ({ key }) => ({ id: key.split("|")[1], ...moderniser(await store.get(key, { type: "json" })) })));
    return json({ attente: liste.filter((r) => r.title).sort((a, b) => b.id.localeCompare(a.id)) });
  }

  const origine = req.headers.get("origin");
  if (origine && origine !== url.origin) return json({ erreur: "origine refusée" }, 403);
  let corps;
  try { corps = await req.json(); } catch { return json({ erreur: "demande illisible" }, 400); }
  corps ??= {};

  if (moderation) {
    if (corps.action !== "retirer" || typeof corps.id !== "string" || !ID.test(corps.id)) return json({ erreur: "demande invalide" }, 400);
    const { blobs } = await store.list({ prefix: `photo|${corps.id}` });
    await Promise.all([`attente|${corps.id}`, ...blobs.map((b) => b.key)].map((cle) => store.delete(cle)));
    return json({ ok: true });
  }

  // Champ invisible rempli uniquement par les robots : on fait comme si tout allait bien.
  if (corps.site) return json({ ok: true }, 201);

  const { r, erreur } = verifier(corps);
  if (erreur) return json({ erreur }, 400);
  const photos = lirePhotos(corps);
  if (!photos) return json({ erreur: "Une des photos n'a pas pu être lue." }, 400);
  if (photos.reduce((n, [, octets]) => n + octets.length, 0) > MAX_PHOTOS) return json({ erreur: "Les photos sont trop lourdes. Retirez-en quelques-unes." }, 413);
  const { blobs } = await store.list({ prefix: "attente|" });
  if (blobs.length >= MAX_ATTENTE) return json({ erreur: "Trop de recettes sont en attente. Réessayez plus tard." }, 503);

  const { id, date } = nouvelId();
  await Promise.all(photos.map(([suffixe, octets]) => store.set(`photo|${id}${suffixe}`, new Blob([octets]))));
  await store.setJSON(`attente|${id}`, { ...r, date });
  return json({ ok: true }, 201);
};

export const config = {
  path: "/api/recettes",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
