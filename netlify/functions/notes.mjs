// Notes des recettes (1 à 5 toques), stockées dans Netlify Blobs.
// Un vote = une clé vide « chemin/de/la/recette|visiteur|note » : pas de compteur
// partagé, donc deux votes simultanés ne peuvent pas s'écraser.
import { getStore } from "@netlify/blobs";

const CHEMIN = /^\/(?:[a-z0-9_-]+\/){1,3}$/;
const VISITEUR = /^[a-f0-9-]{36}$/;

const json = (corps, statut = 200, entetes = {}) =>
  new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...entetes },
  });

const prefixe = (chemin) => `${chemin.slice(1, -1)}|`;

// Regroupe les votes par recette : Map(chemin → { nombre, somme }).
function compter(blobs) {
  const votes = new Map();
  for (const { key } of blobs) {
    const [recette, visiteur, note] = key.split("|");
    if (note >= 1 && note <= 5) votes.set(`${recette}|${visiteur}`, Number(note));
  }
  const recettes = new Map();
  for (const [cle, note] of votes) {
    const chemin = `/${cle.split("|")[0]}/`;
    const r = recettes.get(chemin) ?? { nombre: 0, somme: 0 };
    r.nombre += 1;
    r.somme += note;
    recettes.set(chemin, r);
  }
  return recettes;
}

const arrondi = ({ nombre, somme }) => ({ nombre, moyenne: nombre ? Math.round((somme / nombre) * 10) / 10 : 0 });

async function total(store, chemin) {
  const { blobs } = await store.list({ prefix: prefixe(chemin) });
  return arrondi(compter(blobs).get(chemin) ?? { nombre: 0, somme: 0 });
}

// Les mieux notées d'abord. Trois notes fictives de 3 sont ajoutées à chaque
// recette : un seul 5 ne passe pas devant une recette aimée par beaucoup de monde.
async function classement(store) {
  const { blobs } = await store.list();
  const score = ({ nombre, somme }) => (somme + 9) / (nombre + 3);
  return [...compter(blobs)]
    .filter(([, r]) => r.somme / r.nombre >= 3)
    .sort(([a, x], [b, y]) => score(y) - score(x) || y.nombre - x.nombre || a.localeCompare(b))
    .slice(0, 12)
    .map(([recette, r]) => ({ recette, ...arrondi(r) }));
}

async function estUneRecette(chemin, origine) {
  const page = await fetch(new URL(chemin, origine));
  return page.ok && /data-notes[= >]/.test(await page.text());
}

export default async (req, context) => {
  const url = new URL(req.url);
  // Les aperçus Netlify ont leurs propres notes, séparées du vrai site.
  const nom = context?.deploy?.context && context.deploy.context !== "production" ? "notes-apercu" : "notes";
  const store = getStore({ name: nom, consistency: "strong" });

  if (req.method === "GET") {
    if (url.searchParams.has("classement"))
      return json(await classement(store), 200, { "netlify-cdn-cache-control": "public, s-maxage=300" });
    const chemin = url.searchParams.get("recette") ?? "";
    if (!CHEMIN.test(chemin)) return json({ erreur: "recette invalide" }, 400);
    return json(await total(store, chemin), 200, { "netlify-cdn-cache-control": "public, s-maxage=60" });
  }

  if (req.method !== "POST") return json({ erreur: "méthode non autorisée" }, 405);

  // Refuse les votes envoyés depuis un autre site.
  const origine = req.headers.get("origin");
  if (origine && origine !== url.origin) return json({ erreur: "origine refusée" }, 403);

  let corps;
  try { corps = await req.json(); } catch { return json({ erreur: "demande illisible" }, 400); }
  const { recette, visiteur, note } = corps ?? {};
  if (typeof recette !== "string" || !CHEMIN.test(recette)) return json({ erreur: "recette invalide" }, 400);
  if (typeof visiteur !== "string" || !VISITEUR.test(visiteur)) return json({ erreur: "visiteur invalide" }, 400);
  if (!Number.isInteger(note) || note < 0 || note > 5) return json({ erreur: "note invalide" }, 400);
  if (!(await estUneRecette(recette, url.origin))) return json({ erreur: "recette inconnue" }, 404);

  // note = 0 retire le vote ; sinon la nouvelle note remplace l'ancienne.
  const base = `${prefixe(recette)}${visiteur}|`;
  const cle = `${base}${note}`;
  if (note > 0) await store.set(cle, "1");
  const { blobs } = await store.list({ prefix: base });
  await Promise.all(blobs.filter((b) => b.key !== cle).map((b) => store.delete(b.key)));
  return json(await total(store, recette));
};

export const config = {
  path: "/api/notes",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
