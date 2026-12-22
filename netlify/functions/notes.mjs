// Notes des recettes (1 à 5 étoiles), stockées dans Netlify Blobs.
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

async function total(store, chemin) {
  const { blobs } = await store.list({ prefix: prefixe(chemin) });
  const parVisiteur = new Map();
  for (const { key } of blobs) {
    const [, visiteur, note] = key.split("|");
    if (note >= 1 && note <= 5) parVisiteur.set(visiteur, Number(note));
  }
  const notes = [...parVisiteur.values()];
  const somme = notes.reduce((a, b) => a + b, 0);
  return { nombre: notes.length, moyenne: notes.length ? Math.round((somme / notes.length) * 10) / 10 : 0 };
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
