// Outils partagés par les fonctions notes et commentaires.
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
