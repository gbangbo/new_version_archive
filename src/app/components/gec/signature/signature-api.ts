/**
 * Circuit de signature (« parapheur ») d'un document de courrier.
 *
 * Déclenché à la clôture d'une imputation : la version finale du fil est
 * figée en PDF, on désigne les signataires, on réserve les emplacements de
 * signature sur les pages, et le document part au paraphe puis à la signature.
 *
 * ── ÉTAT ACTUEL ────────────────────────────────────────────────────────────
 * Le circuit n'est PAS encore persisté côté serveur : les endpoints listés
 * plus bas restent à construire (voir signature-backend.txt). En
 * attendant, le dossier de signature voyage DANS le PDF lui-même (voir
 * `DossierSignature` et `signature-pdf.ts`) et chaque geste republie le
 * document dans le fil par l'endpoint de message, déjà en service.
 *
 * Conséquence assumée et demandée : **aucun contrôle de tour ni d'identité**.
 * Tout le monde peut parapher et signer n'importe quelle place, tant que le
 * circuit n'est pas en place côté serveur. `rang` et `statut` sont donc
 * renseignés et affichés, mais jamais opposés à l'utilisateur.
 */

import {environment} from '../../../../environments/environment';

// ══ Endpoints ══════════════════════════════════════════════════════════════

/**
 * Conversion d'un document Word en PDF — **en service**.
 *
 * POST `api/:imputations/convertir-word-pdf`, corps `{ uid_piece }` :
 * l'uid de la pièce Word du fil. Un .docx ne peut pas être converti
 * fidèlement dans un navigateur, d'où cet appel ; une pièce déjà au format
 * PDF ne passe pas par là.
 */
export const CONVERTIR_WORD_PDF_URL = `${environment.api_url}api/:imputations/convertir-word-pdf`;

/** Création du circuit — à construire. */
export const PARAPHEUR_URL = `${environment.api_url}api/:parapheurs`;
/** Consultation d'un circuit — à construire. */
export const PARAPHEUR_DETAIL_URL = `${environment.api_url}api/:parapheurs/detail`;
/** Dépôt d'une signature — à construire. */
export const PARAPHEUR_SIGNER_URL = `${environment.api_url}api/:parapheurs/signer`;
/** Dépôt des paraphes — à construire. */
export const PARAPHEUR_PARAPHER_URL = `${environment.api_url}api/:parapheurs/parapher`;
/** Refus motivé — à construire. */
export const PARAPHEUR_REFUSER_URL = `${environment.api_url}api/:parapheurs/refuser`;
/** Spécimen de signature et de paraphe de l'utilisateur — à construire. */
export const SPECIMEN_URL = `${environment.api_url}api/:parapheurs/specimen`;

// ══ Modèle ═════════════════════════════════════════════════════════════════

export type RoleSignataire = 'SIGNATAIRE' | 'PARAPHEUR' | 'VISA';
export type StatutSignataire = 'EN_ATTENTE' | 'PARAPHE' | 'SIGNE' | 'REFUSE';
export type OrdreCircuit = 'SEQUENTIEL' | 'PARALLELE';
export type TypeEmplacement = 'SIGNATURE' | 'PARAPHE';

export const ROLE_LIBELLES: Record<RoleSignataire, string> = {
    SIGNATAIRE: 'Signataire',
    PARAPHEUR: 'Paraphe seul',
    VISA: 'Visa',
};

/**
 * Une place réservée sur une page.
 *
 * `x`, `y`, `largeur` et `hauteur` sont des **ratios de la page affichée**
 * (0 à 1), jamais des pixels : un emplacement posé à 150 % de zoom doit
 * retomber au même endroit à 50 %, sur un autre écran, et dans le PDF produit.
 * `x`/`y` désignent le coin SUPÉRIEUR GAUCHE, comme à l'écran.
 */
export interface EmplacementSignature {
    id: string;
    /** `id` de la ligne signataire à qui la place revient. */
    signataire: string;
    type: TypeEmplacement;
    /** Numéro de page, à partir de 1. Pour un paraphe : page de référence. */
    page: number;
    x: number;
    y: number;
    largeur: number;
    hauteur: number;
}

/** Une ligne du circuit. */
export interface LigneSignataire {
    id: string;
    /** uid du compte dans l'annuaire. */
    compte: string;
    nom: string;
    fonction: string;
    email: string;
    role: RoleSignataire;
    /** Ordre de passage, à partir de 1. Affiché, jamais imposé pour l'instant. */
    rang: number;
    statut: StatutSignataire;
    motifRefus: string;
    /** Horodatage du geste, format d'affichage. */
    dateAction: string;
    /** Tracé apposé, en data-URL PNG. Vide tant que la personne n'a rien fait. */
    trace: string;
    /** Initiales apposées en paraphe, en data-URL PNG. */
    traceParaphe: string;
    /**
     * uid rendu par `api/:imputations/signataire` pour cette ligne.
     * Vide tant que le serveur n'a pas numéroté : c'est lui qui permet de
     * MODIFIER la ligne (action 2) au lieu d'en créer une seconde.
     */
    uidServeur?: string;
    /** Idem pour `api/:imputations/parapheur`, qui tient ses propres lignes. */
    uidServeurParaphe?: string;
}

/**
 * Dossier de signature complet.
 *
 * Tant que le serveur ne le stocke pas, cet objet est sérialisé dans les
 * métadonnées du PDF produit : le document est alors son propre parapheur et
 * se transmet par le fil de la conversation.
 */
export interface DossierSignature {
    /** Version du format, pour pouvoir le faire évoluer sans casser l'existant. */
    version: number;
    /** uid de l'imputation d'origine. */
    imputation: string;
    /** Nom lisible du document signé. */
    documentNom: string;
    nombrePages: number;
    ordre: OrdreCircuit;
    /** Le document est-il soumis au paraphe page par page ? */
    avecParaphe: boolean;
    /** Pages à parapher, à partir de 1. Vide = toutes les pages. */
    pagesParaphe: number[];
    signataires: LigneSignataire[];
    emplacements: EmplacementSignature[];
    creePar: string;
    creeLe: string;
    /**
     * uid de la pièce jointe qui ancre le circuit côté serveur.
     *
     * Les deux endpoints du back sont rattachés à une PIÈCE, or chaque geste
     * republie le document et crée donc une pièce de plus. Tout le circuit
     * reste accroché à la pièce publiée à la clôture, sinon les lignes se
     * disperseraient sur autant de pièces que de signatures. Il voyage dans
     * les métadonnées du PDF, donc chaque signataire retrouve la même ancre.
     */
    piece?: string;
}

// ══ Fabrication ════════════════════════════════════════════════════════════

/** Identifiant local, suffisant tant que le serveur ne numérote pas. */
export function nouvelId(prefixe: string): string {
    return prefixe + '-' + Date.now().toString(36) + '-'
        + Math.floor(Math.random() * 1e6).toString(36);
}

export function dossierVide(imputation: string, auteur: string): DossierSignature {
    return {
        version: 1,
        imputation,
        documentNom: '',
        nombrePages: 0,
        ordre: 'SEQUENTIEL',
        avecParaphe: false,
        pagesParaphe: [],
        signataires: [],
        emplacements: [],
        creePar: auteur,
        creeLe: new Date().toISOString(),
        piece: '',
    };
}

/** Teintes de reconnaissance des signataires, dans l'ordre du circuit. */
const COULEURS = [
    '#2563EB', '#059669', '#D97706', '#DB2777',
    '#7C3AED', '#0891B2', '#CA8A04', '#DC2626',
];

export function couleurSignataire(rang: number): string {
    return COULEURS[(Math.max(1, rang) - 1) % COULEURS.length];
}

/** Initiales d'un nom, pour le paraphe par défaut. */
export function initialesDe(nom: string): string {
    return (nom || '')
        .split(' ')
        .filter(m => m)
        .map(m => m[0])
        .join('')
        .slice(0, 3)
        .toUpperCase() || '?';
}

// ══ Emplacements par défaut ════════════════════════════════════════════════

/** Proportions du bloc de signature, en ratio de la page. */
const BLOC_LARGEUR = 0.26;
const BLOC_HAUTEUR = 0.085;
const BLOC_MARGE_BASSE = 0.06;
const PARAPHE_LARGEUR = 0.09;
const PARAPHE_HAUTEUR = 0.032;

/**
 * Dispose les blocs de signature sur la dernière page, côte à côte, dans
 * l'ordre du circuit.
 *
 * Il y a TOUJOURS des places réservées, même si l'émetteur ne touche pas à
 * l'étape de placement : c'est la demande « prévoir des places pour les
 * signatures directes ». Au-delà de trois signataires on passe à la ligne,
 * sinon les blocs deviennent illisibles.
 */
export function emplacementsParDefaut(
    signataires: LigneSignataire[], nombrePages: number
): EmplacementSignature[] {
    const page = Math.max(1, nombrePages);
    const concernes = signataires.filter(s => s.role !== 'PARAPHEUR');
    if (!concernes.length) return [];

    const parLigne = Math.min(3, concernes.length);
    const lignes = Math.ceil(concernes.length / parLigne);
    const places: EmplacementSignature[] = [];

    concernes.forEach((s, i) => {
        const ligne = Math.floor(i / parLigne);
        const colonne = i % parLigne;
        // Les colonnes se répartissent l'espace utile, marges comprises.
        const pas = (1 - 0.1) / parLigne;
        const x = 0.05 + pas * colonne + (pas - BLOC_LARGEUR) / 2;
        // La dernière ligne de blocs touche la marge basse, les autres au-dessus.
        const depuisLeBas = BLOC_MARGE_BASSE + (lignes - 1 - ligne) * (BLOC_HAUTEUR + 0.025);

        places.push({
            id: nouvelId('emp'),
            signataire: s.id,
            type: 'SIGNATURE',
            page,
            x: Math.max(0.02, Math.min(x, 1 - BLOC_LARGEUR - 0.02)),
            y: 1 - depuisLeBas - BLOC_HAUTEUR,
            largeur: BLOC_LARGEUR,
            hauteur: BLOC_HAUTEUR,
        });
    });

    return places;
}

/**
 * Emplacement de paraphe par défaut : coin bas-droit, les parapheurs alignés
 * de droite à gauche pour ne jamais se chevaucher.
 */
export function emplacementParapheParDefaut(
    signataire: LigneSignataire, position: number
): EmplacementSignature {
    return {
        id: nouvelId('emp'),
        signataire: signataire.id,
        type: 'PARAPHE',
        page: 1,
        x: 1 - 0.04 - PARAPHE_LARGEUR - position * (PARAPHE_LARGEUR + 0.012),
        y: 1 - 0.035 - PARAPHE_HAUTEUR,
        largeur: PARAPHE_LARGEUR,
        hauteur: PARAPHE_HAUTEUR,
    };
}

/** Qui doit parapher : les parapheurs désignés, sinon personne. */
export function parapheurs(dossier: DossierSignature): LigneSignataire[] {
    if (!dossier.avecParaphe) return [];
    return dossier.signataires.filter(s => s.role === 'SIGNATAIRE' || s.role === 'PARAPHEUR');
}

/** Les pages effectivement à parapher, numérotées à partir de 1. */
export function pagesAParapher(dossier: DossierSignature): number[] {
    if (!dossier.avecParaphe) return [];
    if (dossier.pagesParaphe?.length) {
        return [...dossier.pagesParaphe].sort((a, b) => a - b);
    }
    return Array.from({length: dossier.nombrePages}, (_, i) => i + 1);
}

/** Avancement du circuit, pour les badges et les récapitulatifs. */
export function avancement(dossier: DossierSignature): { faits: number; total: number } {
    const concernes = dossier.signataires.filter(s => s.role !== 'VISA');
    const faits = concernes.filter(s => s.statut === 'SIGNE').length;
    return {faits, total: concernes.length};
}

export function circuitTermine(dossier: DossierSignature): boolean {
    const a = avancement(dossier);
    return a.total > 0 && a.faits === a.total;
}
