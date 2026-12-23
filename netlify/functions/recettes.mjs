// Recettes proposées par les visiteurs sur /proposer/, gardées dans Netlify Blobs
// jusqu'à leur relecture dans /moderation/. C'est le navigateur du relecteur qui
// publie (commit GitHub), puis demande ici le retrait de la file.
// Clés : « attente|identifiant » (texte) et « photo|identifiant » (JPEG).
import { getStore } from "@netlify/blobs";
import { LIEN, estModerateur, json, nettoyer, nomStore, nouvelId } from "../lib/commun.mjs";

const ID = /^\d{17}-[a-f0-9]{8}$/;
const MAX_ATTENTE = 100;
const MAX_PHOTO = 3_000_000;
const CATEGORIES = ["plat-principal", "dessert", "entree", "accompagnement", "aperitif", "cocktail", "sauce"];
const DIFFICULTES = ["Facile", "Moyen", "Difficile"];
const BUDGETS = ["Bon Marché", "Moyen", "Cher"];

const ligne = (v) => nettoyer(v).replace(/\s+/g, " ");
// Une ligne = un élément ; on enlève les puces et les « 1. » ou « 2) » tapés à la main.
const lignes = (v) => nettoyer(v).split("\n")
  .map((l) => l.replace(/^\s*(?:[-•*–]\s+|\d{1,2}[.)]\s+)/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
const entier = (v, min, max) => {
  const n = /^\d{1,4}$/.test(String(v ?? "")) ? Number(v) : NaN;
  return n >= min && n <= max ? n : null;
};

function verifier(corps) {
  const r = {
    titre: ligne(corps.titre), categorie: corps.categorie, difficulte: corps.difficulte, budget: corps.budget,
    personnes: entier(corps.personnes, 1, 100), preparation: entier(corps.preparation, 1, 2880), cuisson: entier(corps.cuisson, 0, 2880),
    ingredients: lignes(corps.ingredients), etapes: lignes(corps.etapes), astuce: ligne(corps.astuce), nom: ligne(corps.nom),
  };
  const erreur =
    r.titre.length < 3 || r.titre.length > 100 || !/[a-z0-9]/i.test(r.titre.normalize("NFD")) ? "Indiquez le nom de la recette (3 à 100 caractères)."
    : !CATEGORIES.includes(r.categorie) ? "Choisissez une catégorie."
    : !DIFFICULTES.includes(r.difficulte) ? "Choisissez une difficulté."
    : !BUDGETS.includes(r.budget) ? "Choisissez un budget."
    : r.personnes === null ? "Indiquez le nombre de personnes (1 à 100)."
    : r.preparation === null || r.cuisson === null ? "Indiquez les temps en minutes, en chiffres."
    : r.ingredients.length < 1 || r.ingredients.length > 50 || r.ingredients.some((i) => i.length > 200) ? "Écrivez un ingrédient par ligne (50 au maximum, 200 caractères par ligne)."
    : r.etapes.length < 1 || r.etapes.length > 40 || r.etapes.some((e) => e.length > 1500) ? "Écrivez une étape par ligne (40 au maximum, 1500 caractères par ligne)."
    : r.astuce.length > 500 ? "L'astuce est trop longue (500 caractères maximum)."
    : r.nom.length < 2 || r.nom.length > 40 ? "Indiquez un prénom ou un pseudo (2 à 40 caractères)."
    : [r.titre, r.astuce, r.nom, ...r.ingredients, ...r.etapes].some((v) => LIEN.test(v)) ? "Les liens ne sont pas acceptés dans les recettes."
    : corps.accord !== true ? "Cochez la case d'accord pour envoyer votre recette."
    : null;
  return { r, erreur };
}

export default async (req, context) => {
  const url = new URL(req.url);
  const store = getStore({ name: nomStore("recettes", context), consistency: "strong" });
  if (req.method !== "GET" && req.method !== "POST") return json({ erreur: "méthode non autorisée" }, 405);
  const moderation = url.searchParams.has("moderation");
  if ((moderation || req.method === "GET") && !(await estModerateur(req))) return json({ erreur: "accès réservé" }, 403);

  if (req.method === "GET") {
    const demande = url.searchParams.get("photo");
    if (demande !== null) {
      const image = ID.test(demande) ? await store.get(`photo|${demande}`, { type: "arrayBuffer" }) : null;
      return image
        ? new Response(image, { headers: { "content-type": "image/jpeg", "cache-control": "no-store", "x-content-type-options": "nosniff" } })
        : json({ erreur: "photo introuvable" }, 404);
    }
    const { blobs } = await store.list({ prefix: "attente|" });
    const liste = await Promise.all(blobs.map(async ({ key }) => ({ id: key.split("|")[1], ...(await store.get(key, { type: "json" })) })));
    return json({ attente: liste.filter((r) => r.titre).sort((a, b) => b.id.localeCompare(a.id)) });
  }

  const origine = req.headers.get("origin");
  if (origine && origine !== url.origin) return json({ erreur: "origine refusée" }, 403);
  let corps;
  try { corps = await req.json(); } catch { return json({ erreur: "demande illisible" }, 400); }
  corps ??= {};

  if (moderation) {
    if (corps.action !== "retirer" || typeof corps.id !== "string" || !ID.test(corps.id)) return json({ erreur: "demande invalide" }, 400);
    await Promise.all([store.delete(`attente|${corps.id}`), store.delete(`photo|${corps.id}`)]);
    return json({ ok: true });
  }

  // Champ invisible rempli uniquement par les robots : on fait comme si tout allait bien.
  if (corps.site) return json({ ok: true }, 201);

  const { r, erreur } = verifier(corps);
  if (erreur) return json({ erreur }, 400);
  let photo = null;
  if (corps.photo) {
    photo = typeof corps.photo === "string" ? Buffer.from(corps.photo, "base64") : Buffer.alloc(0);
    if (photo.length > MAX_PHOTO) return json({ erreur: "La photo est trop lourde." }, 413);
    if (photo.subarray(0, 3).toString("hex") !== "ffd8ff") return json({ erreur: "La photo n'a pas pu être lue." }, 400);
  }
  const { blobs } = await store.list({ prefix: "attente|" });
  if (blobs.length >= MAX_ATTENTE) return json({ erreur: "Trop de recettes sont en attente. Réessayez plus tard." }, 503);

  const { id, date } = nouvelId();
  if (photo) await store.set(`photo|${id}`, new Blob([photo]));
  await store.setJSON(`attente|${id}`, { ...r, photo: Boolean(photo), date });
  return json({ ok: true }, 201);
};

export const config = {
  path: "/api/recettes",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
