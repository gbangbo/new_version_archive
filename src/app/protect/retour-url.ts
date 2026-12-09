/**
 * Destination demandée avant la connexion.
 *
 * Un lien profond reçu par mail — /gec/imputation/<uid> par exemple — arrive
 * souvent sur un navigateur où aucune session n'est ouverte. Plutôt que de
 * déposer l'utilisateur sur l'accueil après qu'il se soit identifié, on
 * transporte le chemin demandé en paramètre d'URL de la page de connexion,
 * et l'on y revient une fois la session créée (double authentification
 * comprise).
 *
 * Le paramètre d'URL a été préféré à sessionStorage : il survit à un
 * rafraîchissement de la page de connexion et reste lisible dans la barre
 * d'adresse.
 */
export const PARAM_RETOUR = 'retour';

/**
 * Ne laisse passer qu'un chemin interne à l'application.
 *
 * Sans ce filtre, n'importe qui pourrait fabriquer
 * `/auth/connexion?retour=https://site-pirate/...` et faire atterrir
 * l'utilisateur ailleurs juste après qu'il a saisi son mot de passe.
 * On écarte aussi les chemins d'authentification, qui feraient boucler.
 */
export function cheminDeRetour(valeur: string | null | undefined): string | null {
    const chemin = (valeur || '').trim();
    if (!chemin) return null;
    if (!chemin.startsWith('/')) return null;
    // `//site-pirate` est une URL absolue pour le navigateur.
    if (chemin.startsWith('//')) return null;
    if (chemin.startsWith('/auth/')) return null;
    return chemin;
}

/** Options de navigation vers la connexion, avec le retour s'il y en a un. */
export function parametresRetour(retour: string | null): { queryParams?: any } {
    return retour ? {queryParams: {[PARAM_RETOUR]: retour}} : {};
}
