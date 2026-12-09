/**
 * Reconstitution des « documents de travail » d'un fil d'imputation.
 *
 * Chaque passage sur le poste republie un NOUVEAU fichier dans la
 * conversation : un même document qui a circulé chez cinq personnes y laisse
 * cinq pièces. Une liste à plat obligerait l'émetteur à deviner laquelle est
 * la version à signer.
 *
 * On regroupe donc les pièces par **document**, chacun portant ses versions
 * successives, la plus récente en tête.
 *
 * ── COMMENT LA FILIATION EST ÉTABLIE ──────────────────────────────────────
 * 1. `piece_source` si l'API la renseigne — c'est la bonne façon, et elle est
 *    décrite dans docs/BACKEND-SIGNATURE.md : l'identifiant de la pièce
 *    d'origine est connu du navigateur au moment où la contribution revient
 *    du poste (`RetourEdition.pieceId`), il suffit de le transmettre.
 * 2. À défaut, le nom : le poste nomme ses retours
 *    `<base>_<contributeur>_<horodatage>.docx`. On retire les deux derniers
 *    segments quand le dernier ressemble à un horodatage, et il reste `base`.
 *    Ce repli rattrape tout ce qui est DÉJÀ dans les fils ; un fichier qui ne
 *    suit pas la convention reste simplement seul sur sa ligne, jamais
 *    regroupé à tort.
 */

import {Imputation, ImputationFichier} from '../imputation/imputation-api';

/** Extensions acceptées comme version finale signable. */
const EXTENSIONS = ['doc', 'docx', 'odt', 'rtf', 'pdf'];

export interface VersionPiece {
    fichier: ImputationFichier;
    /** Qui a déposé cette version. */
    auteur: string;
    /** Date d'affichage. */
    date: string;
    ts: number;
    /** Mot joint au dépôt, s'il y en a un : c'est ce qui distingue les versions. */
    commentaire: string;
    /** Version issue de la pièce d'origine du document, pas du fil. */
    origine: boolean;
}

export interface DocumentDeTravail {
    cle: string;
    /** Nom lisible, celui de la version la plus récente. */
    nom: string;
    /** Versions, la plus récente d'abord. */
    versions: VersionPiece[];
}

/** Base du nom, extension retirée. */
function baseDe(nom: string): string {
    const point = nom.lastIndexOf('.');
    return point > 0 ? nom.slice(0, point) : nom;
}

/**
 * Un horodatage : au moins six caractères, commençant par un chiffre, et
 * composé uniquement de chiffres et de séparateurs. Assez strict pour ne pas
 * confondre avec un numéro de dossier court, assez large pour accepter
 * `20261119-143215`, `2026-11-19T14h32` ou `1763561535000`.
 */
function ressembleAUnHorodatage(segment: string): boolean {
    return /^[0-9][0-9Thms:._-]{5,}$/i.test(segment);
}

/** Clé de regroupement d'une pièce : sa filiation. */
function cleDocument(fichier: ImputationFichier): string {
    const source = fichier.raw?.piece_source || fichier.raw?.pieceSource;
    if (source) return 'src:' + String(source);

    const segments = baseDe(fichier.nom).split('_');
    if (segments.length >= 3 && ressembleAUnHorodatage(segments[segments.length - 1])) {
        // `<base>_<contributeur>_<horodatage>` : on enlève les deux derniers.
        return 'nom:' + segments.slice(0, -2).join('_').toLowerCase();
    }
    return 'nom:' + baseDe(fichier.nom).toLowerCase();
}

function recevable(fichier: ImputationFichier): boolean {
    return !!fichier?.url && EXTENSIONS.indexOf((fichier.extension || '').toLowerCase()) >= 0;
}

/**
 * Tous les documents de travail du fil, le plus récemment modifié en tête.
 *
 * Les pièces du document archivé comptent comme la version d'origine : c'est
 * souvent d'elles que part la rédaction, et une imputation peut très bien se
 * clôturer sur la pièce initiale si personne ne l'a retouchée.
 */
export function documentsDeTravail(imputation: Imputation | null): DocumentDeTravail[] {
    if (!imputation) return [];

    const toutes: VersionPiece[] = [];

    (imputation.piecesJointes || []).filter(recevable).forEach(fichier => {
        toutes.push({
            fichier,
            auteur: imputation.expediteur?.nom || '',
            date: imputation.date,
            ts: imputation.ts || 0,
            commentaire: '',
            origine: true,
        });
    });

    (imputation.messages || []).forEach(message => {
        (message.fichiers || []).filter(recevable).forEach(fichier => {
            toutes.push({
                fichier,
                auteur: message.auteur?.nom || '',
                date: message.date,
                ts: message.ts || 0,
                commentaire: (message.contenu || '').trim(),
                origine: false,
            });
        });
    });

    const groupes = new Map<string, DocumentDeTravail>();
    toutes.forEach(version => {
        const cle = cleDocument(version.fichier);
        const groupe = groupes.get(cle);
        if (groupe) {
            groupe.versions.push(version);
        } else {
            groupes.set(cle, {cle, nom: version.fichier.nom, versions: [version]});
        }
    });

    const documents = Array.from(groupes.values());
    documents.forEach(doc => {
        // Du plus récent au plus ancien ; à horodatage égal, la pièce du fil
        // passe devant la pièce d'origine, qui lui est forcément antérieure.
        doc.versions.sort((a, b) => (b.ts - a.ts) || (Number(a.origine) - Number(b.origine)));
        doc.nom = doc.versions[0].fichier.nom;
    });

    return documents.sort((a, b) => b.versions[0].ts - a.versions[0].ts);
}

/** Le document et la version présélectionnés : la dernière modification. */
export function versionParDefaut(
    documents: DocumentDeTravail[]
): { document: DocumentDeTravail; version: VersionPiece } | null {
    // On vise en priorité le dernier document bureautique édité : c'est lui la
    // « version finale » au sens du process courrier. Un PDF seul ne prend la
    // main que si aucun document bureautique n'a circulé.
    const bureautique = documents.find(d => d.versions[0].fichier.extension !== 'pdf');
    const retenu = bureautique || documents[0];
    return retenu ? {document: retenu, version: retenu.versions[0]} : null;
}
