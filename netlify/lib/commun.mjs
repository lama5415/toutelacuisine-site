// Outils partagés par les fonctions notes, commentaires et recettes.
export const CHEMIN = /^\/(?:[a-z0-9_-]+\/){1,3}$/;

export const VISITEUR = /^[a-f0-9-]{36}$/;

export const json = (corps, statut = 200, entetes = {}) =>
  new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...entetes },
  });

// Les aperçus Netlify ont leurs propres données, séparées du vrai site.
export const nomStore = (nom, context) =>
  context?.deploy?.context && context.deploy.context !== "production" ? `${nom}-apercu` : nom;

export async function estUneRecette(chemin, origine) {
  const page = await fetch(new URL(chemin, origine));
  return page.ok && /data-notes[= >]/.test(await page.text());
}

const DEPOT = "lama5415/toutelacuisine-site";

export const LIEN = /https?:|www\.|\[url|<a\s|\b[a-z0-9-]+\.(?:com|net|org|info|biz|ru|cn|xyz)\b/i;

export const nettoyer = (v) =>
  typeof v === "string"
    ? v.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" || c === "\u200d" ? c : "")).replace(/\n{3,}/g, "\n\n").trim()
    : "";

// L'identifiant commence par la date : l'ordre des clés est l'ordre d'arrivée.
export const nouvelId = () => {
  const date = new Date().toISOString();
  return { date, id: `${date.replace(/\D/g, "")}-${crypto.randomUUID().slice(0, 8)}` };
};

// Relecteur : compte GitHub avec droit d'écriture sur le dépôt.
// Renvoie null si l'accès est permis, sinon la réponse d'erreur à envoyer
// (« code » dit au navigateur ce qui bloque vraiment).
export async function refusModerateur(req) {
  const autorisation = req.headers.get("authorization") ?? "";
  const refus = (code, statut = 403) => json({ erreur: "accès réservé", code }, statut);
  if (!/^Bearer [\x21-\x7e]{10,4000}$/.test(autorisation)) return refus("connexion");
  const r = await fetch(`https://api.github.com/repos/${DEPOT}`, {
    headers: { authorization: autorisation, accept: "application/vnd.github+json", "user-agent": "toutelacuisine-site" },
  }).catch(() => null);
  if (r?.status === 401) return refus("connexion");
  if (!r?.ok) return refus(`github-${r?.status ?? "muet"}`, 502);
  return (await r.json()).permissions?.push === true ? null : refus("droits");
}
