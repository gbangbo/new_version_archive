/**
 * Production du PDF signé.
 *
 * Deux choses se jouent ici :
 *
 *  1. **L'incrustation** des cartouches de signature et des paraphes dans le
 *     PDF, avec pdf-lib — la même bibliothèque que `etiquette-courrier.ts`,
 *     et la même règle : on ne modifie jamais le fichier d'origine, on produit
 *     une nouvelle pièce.
 *  2. **Le transport du dossier de signature** dans les métadonnées du PDF.
 *     C'est une mesure transitoire : tant que le serveur ne stocke pas le
 *     circuit, le document se suffit à lui-même et voyage par le fil de la
 *     conversation. Dès que les endpoints existeront, cette partie deviendra
 *     une simple redondance (voir signature-backend.txt).
 *
 * ── LE POINT DÉLICAT : LES PAGES PIVOTÉES ─────────────────────────────────
 * Les emplacements sont stockés en ratios de la page **telle qu'on la voit**.
 * pdf-lib, lui, dessine dans l'espace utilisateur du PDF, origine en bas à
 * gauche et **sans tenir compte de /Rotate**. Sur un document mixte
 * portrait/paysage, ignorer cette rotation fait tomber les cartouches de
 * travers, hors de la page. `repereDeLaPage` fait la conversion.
 */

import {degrees, PDFDocument, PDFFont, PDFPage, rgb, StandardFonts} from 'pdf-lib';

import {
    DossierSignature,
    EmplacementSignature,
    LigneSignataire,
    pagesAParapher,
    parapheurs,
} from './signature-api';

/** Préfixe qui identifie nos métadonnées parmi celles du document. */
const MARQUEUR = 'ARCHIVEPRO-SIGNATURE:';

// Teintes des cartouches.
const ENCRE = rgb(0.12, 0.16, 0.22);
const ENCRE_CLAIRE = rgb(0.42, 0.47, 0.54);
const TRAIT = rgb(0.80, 0.84, 0.88);
const TRAIT_ATTENTE = rgb(0.62, 0.68, 0.75);
const FOND_ATTENTE = rgb(0.97, 0.98, 0.99);

/**
 * Les polices standard d'un PDF sont encodées en WinAnsi : un caractère hors
 * de ce jeu fait échouer l'écriture. Les noms et fonctions viennent de saisies
 * libres : on ramène les signes typographiques courants et on écarte le reste.
 * Même traitement que dans `etiquette-courrier.ts`.
 */
function nettoyer(texte: string): string {
    return (texte || '')
        .replace(/[‘’‛]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/…/g, '...')
        .replace(/ /g, ' ')
        .replace(/[^ -~¡-ÿ€Œœ]/g, '');
}

/** Coupe un texte à la largeur disponible, en ajoutant des points de suite. */
function tronquer(texte: string, taille: number, largeur: number, police: PDFFont): string {
    const net = nettoyer(texte);
    if (police.widthOfTextAtSize(net, taille) <= largeur) return net;
    let court = net;
    while (court.length > 1 && police.widthOfTextAtSize(court + '...', taille) > largeur) {
        court = court.slice(0, -1);
    }
    return court + '...';
}

// ══ Repère de la page ══════════════════════════════════════════════════════

interface ReperePage {
    /** Largeur et hauteur de la page TELLE QU'ON LA VOIT. */
    largeurVue: number;
    hauteurVue: number;
    /** Rotation à appliquer au contenu pour qu'il se lise à l'endroit. */
    angle: number;
    /**
     * Place un point exprimé en coordonnées « vue » (origine en haut à gauche)
     * dans l'espace utilisateur du PDF.
     */
    versPdf(vx: number, vy: number): { x: number; y: number };
}

/**
 * Construit le repère d'une page en tenant compte de son `/Rotate`.
 *
 * Démonstration pour 90° (rotation horaire à l'affichage) : le coin bas-gauche
 * de la page non pivotée se retrouve en haut à gauche de l'écran, l'axe des x
 * descend et l'axe des y part vers la droite — d'où `x = vy, y = vx`.
 */
function repereDeLaPage(page: PDFPage): ReperePage {
    const {width: w, height: h} = page.getSize();
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const droit = angle % 180 === 0;

    return {
        largeurVue: droit ? w : h,
        hauteurVue: droit ? h : w,
        angle,
        versPdf(vx: number, vy: number) {
            switch (angle) {
                case 90:
                    return {x: vy, y: vx};
                case 180:
                    return {x: w - vx, y: vy};
                case 270:
                    return {x: w - vy, y: h - vx};
                default:
                    return {x: vx, y: h - vy};
            }
        },
    };
}

/**
 * Prépare le dessin d'un bloc rectangulaire posé sur la page.
 *
 * Rend l'ancre et l'angle attendus par pdf-lib, plus un `placer` qui convertit
 * des coordonnées LOCALES au bloc (origine en bas à gauche du bloc, axes à
 * l'endroit pour le lecteur) en coordonnées de l'espace utilisateur.
 */
function blocSurLaPage(repere: ReperePage, emp: EmplacementSignature) {
    const vx = emp.x * repere.largeurVue;
    const vy = emp.y * repere.hauteurVue;
    const largeur = emp.largeur * repere.largeurVue;
    const hauteur = emp.hauteur * repere.hauteurVue;

    // pdf-lib ancre un élément pivoté sur son coin bas-gauche d'origine :
    // c'est le bas-gauche du bloc TEL QU'ON LE VOIT.
    const ancre = repere.versPdf(vx, vy + hauteur);
    const rad = (repere.angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    return {
        largeur,
        hauteur,
        ancre,
        rotation: degrees(repere.angle),
        placer(lx: number, ly: number) {
            return {
                x: ancre.x + lx * cos - ly * sin,
                y: ancre.y + lx * sin + ly * cos,
            };
        },
    };
}

// ══ Cartouches ═════════════════════════════════════════════════════════════

interface Polices {
    normale: PDFFont;
    grasse: PDFFont;
}

/**
 * Bloc de signature.
 *
 * Deux états : la **place réservée** (cadre clair, nom de la personne
 * attendue) et la **signature apposée** (tracé, nom, qualité, date, référence).
 * Les deux occupent exactement le même rectangle : la place réservée montre
 * à l'avance où la signature tombera.
 */
async function dessinerSignature(
    pdf: PDFDocument, page: PDFPage, repere: ReperePage,
    emp: EmplacementSignature, qui: LigneSignataire, polices: Polices
): Promise<void> {
    const bloc = blocSurLaPage(repere, emp);
    const signee = !!qui.trace;
    const pad = bloc.hauteur * 0.1;
    const utile = bloc.largeur - pad * 2;

    // Cadre : continu une fois signé, discret tant que la place est libre.
    page.drawRectangle({
        ...bloc.ancre,
        width: bloc.largeur,
        height: bloc.hauteur,
        rotate: bloc.rotation,
        borderWidth: 0.8,
        borderColor: signee ? TRAIT : TRAIT_ATTENTE,
        color: signee ? undefined : FOND_ATTENTE,
        opacity: signee ? undefined : 0.9,
    });

    const tailleNom = Math.min(9, bloc.hauteur * 0.17);
    const tailleDetail = tailleNom * 0.82;

    if (!signee) {
        // Place réservée : on annonce qui est attendu, et on laisse la ligne
        // de signature visible — c'est ce qui guide la personne à l'écran.
        const ligneY = bloc.hauteur * 0.42;
        const depart = bloc.placer(pad, ligneY);
        const arrivee = bloc.placer(bloc.largeur - pad, ligneY);
        page.drawLine({
            start: depart, end: arrivee,
            thickness: 0.7, color: TRAIT_ATTENTE,
        });

        const titre = bloc.placer(pad, bloc.hauteur - pad - tailleNom);
        page.drawText(tronquer('Signature : ' + qui.nom, tailleNom, utile, polices.grasse), {
            ...titre, size: tailleNom, font: polices.grasse,
            color: ENCRE_CLAIRE, rotate: bloc.rotation,
        });

        if (qui.fonction) {
            const sousTitre = bloc.placer(pad, ligneY - tailleDetail * 1.5);
            page.drawText(tronquer(qui.fonction, tailleDetail, utile, polices.normale), {
                ...sousTitre, size: tailleDetail, font: polices.normale,
                color: ENCRE_CLAIRE, rotate: bloc.rotation,
            });
        }
        return;
    }

    // Signature apposée : le tracé occupe la moitié haute, les mentions le bas.
    const image = await integrerTrace(pdf, qui.trace);
    if (image) {
        const hauteurTrace = bloc.hauteur * 0.46;
        const echelle = Math.min(utile / image.width, hauteurTrace / image.height);
        const largeurDessin = image.width * echelle;
        const hauteurDessin = image.height * echelle;
        const coin = bloc.placer(
            pad + (utile - largeurDessin) / 2,
            bloc.hauteur - pad - hauteurDessin
        );
        page.drawImage(image.pdfImage, {
            ...coin, width: largeurDessin, height: hauteurDessin, rotate: bloc.rotation,
        });
    }

    const filetY = bloc.hauteur * 0.46;
    page.drawLine({
        start: bloc.placer(pad, filetY),
        end: bloc.placer(bloc.largeur - pad, filetY),
        thickness: 0.6, color: TRAIT,
    });

    const mentions = [
        {texte: qui.nom, taille: tailleNom, police: polices.grasse, couleur: ENCRE},
        {texte: qui.fonction, taille: tailleDetail, police: polices.normale, couleur: ENCRE_CLAIRE},
        {
            texte: qui.dateAction ? 'Signe le ' + qui.dateAction : '',
            taille: tailleDetail, police: polices.normale, couleur: ENCRE_CLAIRE,
        },
    ].filter(m => m.texte);

    let y = filetY - tailleNom * 1.25;
    mentions.forEach(m => {
        const p = bloc.placer(pad, y);
        page.drawText(tronquer(m.texte, m.taille, utile, m.police), {
            ...p, size: m.taille, font: m.police, color: m.couleur, rotate: bloc.rotation,
        });
        y -= m.taille * 1.3;
    });
}

/** Paraphe : les initiales dans un cadre minuscule, en coin de page. */
async function dessinerParaphe(
    pdf: PDFDocument, page: PDFPage, repere: ReperePage,
    emp: EmplacementSignature, qui: LigneSignataire, polices: Polices
): Promise<void> {
    const bloc = blocSurLaPage(repere, emp);
    const appose = !!(qui.traceParaphe || qui.trace);

    // Tant que la place est libre, le cadre sert à montrer où le paraphe
    // tombera. Une fois posé, **aucun cadre** : un paraphe se trace à même la
    // page, et sur un document de 82 pages un rectangle par page se voit plus
    // que le paraphe lui-même. Les signatures, elles, gardent leur cartouche :
    // il porte le nom, la qualité et la date, qui ont besoin d'une bordure.
    if (!appose) {
        page.drawRectangle({
            ...bloc.ancre,
            width: bloc.largeur,
            height: bloc.hauteur,
            rotate: bloc.rotation,
            borderWidth: 0.6,
            borderColor: TRAIT_ATTENTE,
            color: FOND_ATTENTE,
            opacity: 0.85,
        });
        return;
    }

    const image = await integrerTrace(pdf, qui.traceParaphe || qui.trace);
    const pad = bloc.hauteur * 0.14;

    if (image) {
        const echelle = Math.min(
            (bloc.largeur - pad * 2) / image.width,
            (bloc.hauteur - pad * 2) / image.height
        );
        const largeurDessin = image.width * echelle;
        const hauteurDessin = image.height * echelle;
        const coin = bloc.placer(
            (bloc.largeur - largeurDessin) / 2,
            (bloc.hauteur - hauteurDessin) / 2
        );
        page.drawImage(image.pdfImage, {
            ...coin, width: largeurDessin, height: hauteurDessin, rotate: bloc.rotation,
        });
        return;
    }

    // Repli : les initiales en toutes lettres.
    const taille = bloc.hauteur * 0.5;
    const texte = nettoyer(qui.nom).slice(0, 3).toUpperCase();
    const largeurTexte = polices.grasse.widthOfTextAtSize(texte, taille);
    const p = bloc.placer((bloc.largeur - largeurTexte) / 2, (bloc.hauteur - taille) / 2);
    page.drawText(texte, {
        ...p, size: taille, font: polices.grasse, color: ENCRE, rotate: bloc.rotation,
    });
}

// ══ Intégration des tracés ═════════════════════════════════════════════════

interface TraceIntegre {
    pdfImage: any;
    width: number;
    height: number;
}

/**
 * Cache des images déjà intégrées au document courant.
 *
 * Indispensable : sur un document de 380 pages paraphées, intégrer le PNG du
 * paraphe à chaque page ferait exploser la taille du fichier. pdf-lib partage
 * l'objet image dès lors qu'on ne l'intègre qu'une fois.
 */
let cacheTraces = new Map<string, TraceIntegre | null>();

async function integrerTrace(pdf: PDFDocument, dataUrl: string): Promise<TraceIntegre | null> {
    if (!dataUrl) return null;
    if (cacheTraces.has(dataUrl)) return cacheTraces.get(dataUrl) || null;

    try {
        const virgule = dataUrl.indexOf(',');
        const base64 = virgule >= 0 ? dataUrl.slice(virgule + 1) : dataUrl;
        const binaire = atob(base64);
        const octets = new Uint8Array(binaire.length);
        for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);

        const estJpeg = dataUrl.indexOf('image/jpeg') >= 0 || dataUrl.indexOf('image/jpg') >= 0;
        const image = estJpeg ? await pdf.embedJpg(octets) : await pdf.embedPng(octets);
        const integre: TraceIntegre = {pdfImage: image, width: image.width, height: image.height};
        cacheTraces.set(dataUrl, integre);
        return integre;
    } catch {
        // Un tracé illisible ne doit pas faire échouer tout le document :
        // le repli textuel prend le relais.
        cacheTraces.set(dataUrl, null);
        return null;
    }
}

// ══ Métadonnées : le dossier voyage dans le PDF ════════════════════════════

/**
 * Le dossier écrit dans le PDF est **allégé des tracés** : ils pèsent des
 * dizaines de kilo-octets chacun et sont déjà dessinés dans les pages. Les
 * conserver en double gonflerait le fichier sans rien apporter.
 */
function dossierAllege(dossier: DossierSignature): DossierSignature {
    return {
        ...dossier,
        signataires: dossier.signataires.map(s => ({...s, trace: '', traceParaphe: ''})),
    };
}

export function lireDossierDepuisPdf(pdf: PDFDocument): DossierSignature | null {
    try {
        const sujet = pdf.getSubject() || '';
        if (sujet.indexOf(MARQUEUR) !== 0) return null;
        const dossier = JSON.parse(sujet.slice(MARQUEUR.length));
        return dossier && dossier.version ? dossier as DossierSignature : null;
    } catch {
        return null;
    }
}

function ecrireDossierDansPdf(pdf: PDFDocument, dossier: DossierSignature): void {
    try {
        pdf.setSubject(MARQUEUR + JSON.stringify(dossierAllege(dossier)));
    } catch {
        // Métadonnées refusées par le document : le PDF reste valide, seul le
        // transport du dossier est perdu. On n'interrompt pas la signature.
    }
}

/** Ouvre un PDF et rend son dossier de signature, s'il en porte un. */
export async function lireDossier(octets: ArrayBuffer | Uint8Array): Promise<DossierSignature | null> {
    try {
        const pdf = await PDFDocument.load(octets, {ignoreEncryption: true});
        return lireDossierDepuisPdf(pdf);
    } catch {
        return null;
    }
}

// ══ Production ═════════════════════════════════════════════════════════════

/**
 * Applique le dossier sur le PDF d'origine et rend les octets du document
 * produit.
 *
 * Appelée à chaque geste : on repart **toujours** du PDF source, jamais d'un
 * PDF déjà tamponné. Sinon les cartouches se superposeraient à chaque passage
 * et une place réservée resterait visible sous la signature qui la remplit.
 */
export async function produirePdfSigne(
    source: ArrayBuffer | Uint8Array, dossier: DossierSignature
): Promise<Uint8Array> {
    cacheTraces = new Map<string, TraceIntegre | null>();

    const pdf = await PDFDocument.load(source, {ignoreEncryption: true});
    const polices: Polices = {
        normale: await pdf.embedFont(StandardFonts.Helvetica),
        grasse: await pdf.embedFont(StandardFonts.HelveticaBold),
    };

    const pages = pdf.getPages();
    const parId = new Map(dossier.signataires.map(s => [s.id, s]));

    // Signatures : une place, une page. Seules les places DÉJÀ remplies sont
    // dessinées. Un cartouche vide incrusté dans le document interdirait de
    // déplacer la place ensuite : l'effacer reviendrait à passer un aplat
    // blanc sur ce qui se trouve dessous — pied de page, mentions, tableau.
    // Les places à remplir restent donc portées par le dossier, et l'écran
    // de signature les affiche.
    for (const emp of dossier.emplacements) {
        if (emp.type !== 'SIGNATURE') continue;
        const page = pages[emp.page - 1];
        const qui = parId.get(emp.signataire);
        if (!page || !qui || !qui.trace) continue;
        await dessinerSignature(pdf, page, repereDeLaPage(page), emp, qui, polices);
    }

    // Paraphes : un gabarit, répliqué sur toutes les pages retenues. C'est la
    // seule façon tenable sur un document de plusieurs centaines de pages.
    const aParapher = pagesAParapher(dossier);
    if (aParapher.length) {
        const gabarits = dossier.emplacements.filter(e => e.type === 'PARAPHE');
        for (const numero of aParapher) {
            const page = pages[numero - 1];
            if (!page) continue;
            const repere = repereDeLaPage(page);
            for (const gabarit of gabarits) {
                const qui = parId.get(gabarit.signataire);
                if (!qui || !(qui.traceParaphe || qui.trace)) continue;
                await dessinerParaphe(pdf, page, repere, {...gabarit, page: numero}, qui, polices);
            }
        }
    }

    ecrireDossierDansPdf(pdf, dossier);
    return pdf.save();
}

/**
 * Déplace des places déjà réservées sur un document publié.
 *
 * Les cartouches vides ont été DESSINÉS dans le PDF à la clôture : déplacer
 * une place dans le dossier ne les efface pas. On recouvre donc les anciennes
 * positions d'un aplat blanc avant de redessiner aux nouvelles — c'est la
 * même mesure que pour apposer un tracé, et elle tient parce que les places
 * sont posées dans des zones vides.
 *
 * `anciennes` décrit les places TELLES QU'ELLES ÉTAIENT ; `dossier` porte
 * déjà les nouvelles coordonnées.
 */
export async function deplacerPlaces(
    source: ArrayBuffer | Uint8Array,
    _anciennes: EmplacementSignature[],
    dossier: DossierSignature
): Promise<Uint8Array> {
    const pdf = await PDFDocument.load(source, {ignoreEncryption: true});
    ecrireDossierDansPdf(pdf, dossier);
    return pdf.save();
}

/** Les emplacements de paraphe manquants, créés au besoin pour un dossier. */
export function gabaritsParaphe(dossier: DossierSignature): EmplacementSignature[] {
    return dossier.emplacements.filter(e => e.type === 'PARAPHE');
}

/** Vrai si quelqu'un doit encore parapher ce dossier. */
export function parapheAttendu(dossier: DossierSignature): boolean {
    return dossier.avecParaphe && parapheurs(dossier).some(s => !s.traceParaphe && !s.trace);
}

/**
 * Appose le geste d'UNE personne sur un PDF déjà tamponné.
 *
 * Pourquoi ne pas simplement rejouer `produirePdfSigne` ? Parce qu'à ce stade
 * on n'a plus le PDF vierge : ce qui circule dans le fil, c'est le document
 * déjà porteur de ses places réservées. Le rejouer superposerait une seconde
 * série de cartouches.
 *
 * On dessine donc uniquement les places de cette personne, chacune précédée
 * d'un **aplat blanc opaque** qui recouvre exactement la place réservée.
 * Les coordonnées étant des ratios identiques d'un passage à l'autre, la
 * couverture est au pixel près et le cadre en pointillé disparaît sous la
 * signature au lieu de transparaître derrière.
 */
export async function apposerPour(
    document: ArrayBuffer | Uint8Array,
    dossier: DossierSignature,
    signataireId: string
): Promise<Uint8Array> {
    cacheTraces = new Map<string, TraceIntegre | null>();

    const pdf = await PDFDocument.load(document, {ignoreEncryption: true});
    const polices: Polices = {
        normale: await pdf.embedFont(StandardFonts.Helvetica),
        grasse: await pdf.embedFont(StandardFonts.HelveticaBold),
    };

    const pages = pdf.getPages();
    const qui = dossier.signataires.find(s => s.id === signataireId);
    if (!qui) return pdf.save();

    const couvrir = (page: PDFPage, repere: ReperePage, emp: EmplacementSignature) => {
        const bloc = blocSurLaPage(repere, emp);
        page.drawRectangle({
            ...bloc.ancre,
            // Un cheveu de débord : un aplat strictement à la taille du cadre
            // laisse parfois apparaître un liseré du pointillé à l'arrondi.
            width: bloc.largeur + 1.2,
            height: bloc.hauteur + 1.2,
            rotate: bloc.rotation,
            color: rgb(1, 1, 1),
        });
    };

    if (qui.trace) {
        for (const emp of dossier.emplacements) {
            if (emp.type !== 'SIGNATURE' || emp.signataire !== qui.id) continue;
            const page = pages[emp.page - 1];
            if (!page) continue;
            const repere = repereDeLaPage(page);
            couvrir(page, repere, emp);
            await dessinerSignature(pdf, page, repere, emp, qui, polices);
        }
    }

    if (qui.traceParaphe) {
        const gabarits = dossier.emplacements
            .filter(e => e.type === 'PARAPHE' && e.signataire === qui.id);
        for (const numero of pagesAParapher(dossier)) {
            const page = pages[numero - 1];
            if (!page) continue;
            const repere = repereDeLaPage(page);
            for (const gabarit of gabarits) {
                const emp = {...gabarit, page: numero};
                couvrir(page, repere, emp);
                await dessinerParaphe(pdf, page, repere, emp, qui, polices);
            }
        }
    }

    ecrireDossierDansPdf(pdf, dossier);
    return pdf.save();
}
