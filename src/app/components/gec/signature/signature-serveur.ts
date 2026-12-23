/**
 * Enregistrement du circuit sur le serveur.
 *
 * Le back n'a pas retenu le contrat proposé dans `docs/api paraph et
 * signature.txt` (une entité « parapheur » portant le circuit). Il a livré
 * deux endpoints beaucoup plus plats, rattachés directement à une PIÈCE
 * JOINTE d'imputation :
 *
 *   POST api/:imputations/signataire   { imputation, piece_jointe, action, signataires[] }
 *   POST api/:imputations/parapheur    { imputation, piece_jointe, action, parapheurs[]  }
 *
 * Conséquences, toutes assumées ici :
 *
 * 1. **La place de signature n'est plus une entité séparée.** Chaque ligne
 *    porte sa propre position (`numero_page`, `position_x`, …). Un signataire
 *    n'a donc QU'UNE place : s'il en avait plusieurs, seule la première
 *    partirait. Les paraphes passent par l'autre endpoint, ce qui règle le
 *    cas courant (une signature + un paraphe pour la même personne).
 * 2. **Signataires et parapheurs sont deux appels distincts**, donc deux
 *    enregistrements à tenir cohérents.
 * 3. **Aucun endpoint de lecture n'existe encore.** Le dossier continue donc
 *    de voyager dans les métadonnées du PDF (voir `signature-pdf.ts`) ; ces
 *    appels doublent cette mémoire côté serveur, ils ne la remplacent pas.
 */

import {environment} from '../../../../environments/environment';
import {DossierSignature, LigneSignataire, TypeEmplacement} from './signature-api';

// ══ Endpoints ══════════════════════════════════════════════════════════════

/** Signataires d'une pièce jointe. */
export const SIGNATAIRES_PIECE_URL = `${environment.api_url}api/:imputations/signataire`;
/** Parapheurs d'une pièce jointe. */
export const PARAPHEURS_PIECE_URL = `${environment.api_url}api/:imputations/parapheur`;

/** Convention maison, identique au reste des écrans. */
export const ACTION_AJOUT = 1;
export const ACTION_MODIF = 2;
export const ACTION_SUPPR = 3;

// ══ Format attendu par le serveur ══════════════════════════════════════════

export interface LigneCircuitApi {
    /** Vide à la création : le serveur numérote. Renseigné pour modifier. */
    uid?: string;
    /** Compte de l'annuaire — seul champ obligatoire avec la position. */
    agent_uid: string;
    /** Rang de passage, à partir de 1. */
    ordre: number;
    statut: string;
    numero_page: number;
    position_x: number;
    position_y: number;
    largeur: number;
    hauteur: number;
    /** Tracé apposé, en data-URL PNG. Vide tant que la personne n'a rien fait. */
    image: string;
}

export interface PayloadCircuitApi {
    imputation: string;
    piece_jointe: string;
    action: number;
    signataires?: LigneCircuitApi[];
    parapheurs?: LigneCircuitApi[];
}

// ══ Conversion ═════════════════════════════════════════════════════════════

/**
 * Place retenue pour une ligne, du type demandé.
 *
 * Le serveur n'accepte qu'une position par ligne : on prend la première, et
 * une ligne sans place part à zéro plutôt que d'être écartée — le serveur
 * doit connaître le signataire même si personne ne lui a réservé d'espace.
 */
function placeDe(dossier: DossierSignature, ligne: LigneSignataire, type: TypeEmplacement) {
    const place = (dossier.emplacements || [])
        .find(e => e.signataire === ligne.id && e.type === type);
    return {
        numero_page: place?.page || 1,
        position_x: place?.x ?? 0,
        position_y: place?.y ?? 0,
        largeur: place?.largeur ?? 0,
        hauteur: place?.hauteur ?? 0,
    };
}

function versLigneApi(
    dossier: DossierSignature, ligne: LigneSignataire, type: TypeEmplacement
): LigneCircuitApi {
    return {
        uid: type === 'SIGNATURE' ? (ligne.uidServeur || '') : (ligne.uidServeurParaphe || ''),
        agent_uid: ligne.compte,
        ordre: ligne.rang,
        statut: ligne.statut,
        ...placeDe(dossier, ligne, type),
        image: type === 'SIGNATURE' ? (ligne.trace || '') : (ligne.traceParaphe || ''),
    };
}

/** Les lignes qui signent : tout le monde sauf les parapheurs seuls. */
export function lignesSignataires(dossier: DossierSignature): LigneCircuitApi[] {
    return (dossier.signataires || [])
        .filter(s => s.role !== 'PARAPHEUR')
        .map(s => versLigneApi(dossier, s, 'SIGNATURE'));
}

/** Les lignes qui paraphent — vide si le paraphe n'a pas été demandé. */
export function lignesParapheurs(dossier: DossierSignature): LigneCircuitApi[] {
    if (!dossier.avecParaphe) return [];
    return (dossier.signataires || [])
        .filter(s => s.role === 'SIGNATAIRE' || s.role === 'PARAPHEUR')
        .map(s => versLigneApi(dossier, s, 'PARAPHE'));
}

/**
 * À la création, les `uid` de lignes sont retirés.
 *
 * Ils appartiennent aux lignes d'une AUTRE pièce — celle de la version
 * précédente du document : les renvoyer ferait modifier des lignes qui ne
 * concernent pas la pièce visée.
 */
function sansUidSiCreation(lignes: LigneCircuitApi[], action: number): LigneCircuitApi[] {
    if (action !== ACTION_AJOUT) return lignes;
    return lignes.map(({uid, ...reste}) => reste as LigneCircuitApi);
}

export function payloadSignataires(
    dossier: DossierSignature, pieceJointe: string, action: number
): PayloadCircuitApi {
    return {
        imputation: dossier.imputation,
        piece_jointe: pieceJointe,
        action,
        signataires: sansUidSiCreation(lignesSignataires(dossier), action),
    };
}

export function payloadParapheurs(
    dossier: DossierSignature, pieceJointe: string, action: number
): PayloadCircuitApi {
    return {
        imputation: dossier.imputation,
        piece_jointe: pieceJointe,
        action,
        parapheurs: sansUidSiCreation(lignesParapheurs(dossier), action),
    };
}

// ══ Lecture des réponses ═══════════════════════════════════════════════════

/**
 * uid de la pièce jointe créée par un message du fil.
 *
 * La forme exacte de la réponse de `api/:imputations/message` n'est pas
 * documentée : on ratisse les emplacements plausibles plutôt que de parier
 * sur un seul. Si rien ne sort, l'appelant le saura et n'enverra pas un
 * `piece_jointe` vide au serveur.
 */
export function uidPieceDepuisReponse(res: any): string {
    const corps = res?.body?.data ?? res?.body ?? res;
    const candidats: any[] = [
        corps?.piece_jointe, corps?.piece, corps?.fichier,
        corps?.data?.piece_jointe, corps?.data?.piece,
        ...(Array.isArray(corps?.pieces) ? corps.pieces : []),
        ...(Array.isArray(corps?.pieces_jointes) ? corps.pieces_jointes : []),
        ...(Array.isArray(corps?.fichiers) ? corps.fichiers : []),
        ...(Array.isArray(corps?.data?.pieces) ? corps.data.pieces : []),
        ...(Array.isArray(corps?.data?.fichiers) ? corps.data.fichiers : []),
        ...(Array.isArray(corps?.message?.pieces) ? corps.message.pieces : []),
    ];

    for (const c of candidats) {
        if (!c) continue;
        if (typeof c === 'string') return c;
        const uid = c.uid || c.id || c.piece_jointe || c.uid_piece;
        if (uid) return String(uid);
    }
    return '';
}

/** Le serveur a-t-il accepté ? Même lecture que partout ailleurs. */
export function reponseOk(res: any): boolean {
    return !!(res?.body?.status || res?.body?.success);
}

/** uid de ligne rendu par le serveur, pour pouvoir modifier ensuite. */
export function uidsLignesDepuisReponse(res: any): string[] {
    const corps = res?.body?.data ?? res?.body ?? res;
    const liste = corps?.signataires || corps?.parapheurs
        || corps?.data?.signataires || corps?.data?.parapheurs;
    if (!Array.isArray(liste)) return [];
    return liste.map((l: any) => String(l?.uid || l?.id || ''));
}
