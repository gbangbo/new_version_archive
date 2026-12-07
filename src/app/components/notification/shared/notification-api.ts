/**
 * ══ MODULE « GESTION DES NOTIFICATIONS » ════════════════════════════════
 *
 * Rappels envoyés par mail autour des **autorisations d'absence** : on
 * paramètre le compte d'envoi, on déclare les types de rappel, on règle par
 * type d'absence quand les rappels partent et à qui, puis on consulte ce qui
 * est parti.
 *
 *   api/:io-parametres-email-societe      → compte SMTP de la société
 *       GET  ?uidparametre=&idsociete=
 *       POST action*(1|2|3), uidparametre, idsociete, host, port, username,
 *            password, use_tls, use_ssl, timeout, from_email, from_name,
 *            email_drh, email_directrice, actif
 *
 *   api/:io-types-rappel                  → référentiel des types de rappel
 *       GET  ?uid=
 *       POST action*(1|2|3), uid, code_type_rappel, lib_type_rappel
 *
 *   api/:io-configurations-rappel-reprise → règles par type d'absence
 *       GET  ?uid=
 *       POST action*(1|2|3), uid, type_absence, jours_avant, frequence_jours,
 *            heure_envoi, actif, rappeler_apres_date, envoyer_agent,
 *            envoyer_drh, envoyer_remplacant, envoyer_directrice
 *
 *   api/:io-rappels-email                 → journal des rappels
 *       GET  ?uid=
 *       POST action*(1|2|3), uid, agent, autorisation_absence, type_rappel,
 *            statut, date_envoi, date_programme, destinataires[], sujet,
 *            message_erreur
 *
 * Le swagger note ces routes `/api/io-...` ; la passerelle attend le segment
 * préfixé `:`, comme partout ailleurs dans le projet.
 */

export const EP_PARAMETRES_EMAIL = 'api/:io-parametres-email-societe';
export const EP_TYPES_RAPPEL = 'api/:io-types-rappel';
export const EP_REGLES_RAPPEL = 'api/:io-configurations-rappel-reprise';
export const EP_RAPPELS_EMAIL = 'api/:io-rappels-email';

/** Types d'absence : référentiel partagé avec le module RH. */
export const EP_TYPES_ABSENCE = 'auth/:save-type-absence';

/** Les actions attendues par ces endpoints (convention maison). */
export const ACTION_CREER = 1;
export const ACTION_MODIFIER = 2;
export const ACTION_SUPPRIMER = 3;

/** Première valeur non vide parmi les noms de champ proposés. */
export function champ(ligne: any, noms: string[], defaut: any = ''): any {
    for (const nom of noms) {
        const v = ligne?.[nom];
        if (v !== undefined && v !== null && v !== '') {
            return v;
        }
    }
    return defaut;
}

/** Les listes arrivent soit à plat, soit dans une enveloppe paginée. */
export function lignesDeReponse(body: any): any[] {
    const d = body?.data;
    if (Array.isArray(d)) return d;
    if (Array.isArray(d?.results)) return d.results;
    if (Array.isArray(body?.results)) return body.results;
    return [];
}

/** Un booléen qui peut arriver en 0/1 ou en chaîne. */
export function versBooleen(v: any, defaut = false): boolean {
    if (v === undefined || v === null || v === '') return defaut;
    return v === true || v === 1 || v === '1' || v === 'true' || v === 'True';
}
