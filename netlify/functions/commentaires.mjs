// Commentaires des recettes, stockés dans Netlify Blobs.
// Un commentaire arrive « en attente » ; il n'est visible qu'une fois accepté
// depuis /moderation/ par un collaborateur du dépôt GitHub (droit d'écriture).
// Clés : « attente|recettes/categorie/slug|identifiant » puis « publie|… ».
import { getStore } from "@netlify/blobs";
import { CHEMIN, estUneRecette, json, nomStore } from "../lib/commun.mjs";

const DEPOT = "lama5415/toutelacuisine-site";
const CLE = /^(attente|publie)\|[a-z0-9_/-]+\|[a-z0-9-]+$/;
const MAX_ATTENTE = 300;
const LIEN = /https?:|www\.|\[url|<a\s|\b[a-z0-9-]+\.(?:com|net|org|info|biz|ru|cn|xyz)\b/i;

const nettoyer = (v) =>
  typeof v === "string"
    ? v.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" || c === "\u200d" ? c : "")).replace(/\n{3,}/g, "\n\n").trim()
    : "";

async function lire(store, prefix, max = 200) {
  const { blobs } = await store.list({ prefix });
  // L'identifiant commence par la date : l'ordre des clés est l'ordre d'arrivée.
  const cles = blobs.map((b) => b.key).sort((a, b) => b.split("|")[2].localeCompare(a.split("|")[2])).slice(0, max);
  const liste = await Promise.all(cles.map(async (cle) => ({ cle, ...(await store.get(cle, { type: "json" })) })));
  return liste.filter((c) => c.texte);
}

async function estModerateur(req) {
  const autorisation = req.headers.get("authorization") ?? "";
  if (!/^Bearer [\w-]{10,255}$/.test(autorisation)) return false;
  const r = await fetch(`https://api.github.com/repos/${DEPOT}`, {
    headers: { authorization: autorisation, accept: "application/vnd.github+json", "user-agent": "toutelacuisine-site" },
  });
  return r.ok && (await r.json()).permissions?.push === true;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const store = getStore({ name: nomStore("commentaires", context), consistency: "strong" });
  const moderation = url.searchParams.has("moderation");

  if (req.method !== "GET" && req.method !== "POST") return json({ erreur: "méthode non autorisée" }, 405);
  if (moderation && !(await estModerateur(req))) return json({ erreur: "accès réservé" }, 403);

  if (req.method === "GET") {
    if (moderation) {
      const [attente, publies] = await Promise.all([lire(store, "attente|", MAX_ATTENTE), lire(store, "publie|", 100)]);
      return json({ attente, publies });
    }
    const chemin = url.searchParams.get("recette") ?? "";
    if (!CHEMIN.test(chemin)) return json({ erreur: "recette invalide" }, 400);
    const liste = await lire(store, `publie|${chemin.slice(1, -1)}|`);
    return json(liste.map(({ nom, texte, date }) => ({ nom, texte, date })), 200, { "netlify-cdn-cache-control": "public, s-maxage=60" });
  }

  const origine = req.headers.get("origin");
  if (origine && origine !== url.origin) return json({ erreur: "origine refusée" }, 403);
  let corps;
  try { corps = await req.json(); } catch { return json({ erreur: "demande illisible" }, 400); }
  corps ??= {};

  if (moderation) {
    const { action, cle } = corps;
    if (typeof cle !== "string" || !CLE.test(cle)) return json({ erreur: "commentaire invalide" }, 400);
    if (action === "supprimer") {
      await store.delete(cle);
      return json({ ok: true });
    }
    if (action === "publier" && cle.startsWith("attente|")) {
      const commentaire = await store.get(cle, { type: "json" });
      if (!commentaire) return json({ erreur: "commentaire introuvable" }, 404);
      await store.setJSON(cle.replace("attente|", "publie|"), commentaire);
      await store.delete(cle);
      return json({ ok: true });
    }
    return json({ erreur: "action inconnue" }, 400);
  }

  // Champ invisible rempli uniquement par les robots : on fait comme si tout allait bien.
  if (corps.site) return json({ ok: true }, 201);

  const { recette } = corps;
  const nom = nettoyer(corps.nom).replace(/\s+/g, " ");
  const texte = nettoyer(corps.texte);
  if (typeof recette !== "string" || !CHEMIN.test(recette)) return json({ erreur: "Recette invalide." }, 400);
  if (nom.length < 2 || nom.length > 40) return json({ erreur: "Indiquez un prénom ou un pseudo (2 à 40 caractères)." }, 400);
  if (texte.length < 3 || texte.length > 1000) return json({ erreur: "Le commentaire doit faire entre 3 et 1000 caractères." }, 400);
  if (LIEN.test(nom) || LIEN.test(texte)) return json({ erreur: "Les liens ne sont pas acceptés dans les commentaires." }, 400);
  if (!(await estUneRecette(recette, url.origin))) return json({ erreur: "Recette inconnue." }, 404);

  const { blobs } = await store.list({ prefix: "attente|" });
  if (blobs.length >= MAX_ATTENTE) return json({ erreur: "Trop de commentaires sont en attente. Réessayez plus tard." }, 503);

  const date = new Date().toISOString();
  const id = `${date.replace(/\D/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
  await store.setJSON(`attente|${recette.slice(1, -1)}|${id}`, { nom, texte, date });
  return json({ ok: true }, 201);
};

export const config = {
  path: "/api/commentaires",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
