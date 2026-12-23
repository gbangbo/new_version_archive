/**
 * Où poser une signature sans écraser quoi que ce soit.
 *
 * Première tentative : lire le contenu TEXTUEL avec pdfjs. Insuffisant — un
 * logo, un bandeau, un tableau ou un filigrane sont invisibles pour cette
 * lecture, et les paraphes atterrissaient dessus.
 *
 * On rend donc la page en TOUT PETIT (quelques dizaines de pixels de large)
 * et on regarde les pixels : tout ce qui n'est pas blanc est occupé, quelle
 * qu'en soit la nature. C'est à la fois plus simple et plus fiable, et le
 * coût est négligeable à cette résolution.
 *
 * Toutes les coordonnées sont des **ratios 0–1 de la page affichée, coin
 * supérieur gauche**, comme partout ailleurs dans le module.
 */

import * as pdfjsLib from 'pdfjs-dist';

/** Grille d'occupation d'une page : une case vraie = quelque chose est dessiné. */
export interface Occupation {
    colonnes: number;
    lignes: number;
    /** `colonnes * lignes` cases, lues ligne par ligne depuis le haut. */
    cases: Uint8Array;
}

/** Largeur d'analyse, en cases. Au-delà, on paie sans rien gagner. */
const COLONNES = 60;

/** En deçà de cette clarté, la case est considérée comme occupée. */
const SEUIL_BLANC = 244;

/** Marge de respiration autour d'un cartouche, en ratio de page. */
const AIR = 0.012;

/** Ouvre le PDF pour analyse. Le tampon est copié : pdfjs le détache. */
export async function ouvrirPourAnalyse(octets: Uint8Array): Promise<any> {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/assets/pdfjs/pdf.worker.mjs';
    const copie = new Uint8Array(octets);
    return pdfjsLib.getDocument({data: copie}).promise;
}

/**
 * Grille d'occupation d'une page, obtenue en la rendant en miniature.
 *
 * Rend `null` si la page ne peut pas être rendue : l'appelant retombe alors
 * sur le placement fixe, qui vaut mieux que pas de place du tout.
 */
export async function occupationPage(document_: any, numeroPage: number): Promise<Occupation | null> {
    try {
        const page = await document_.getPage(numeroPage);
        const naturel = page.getViewport({scale: 1});
        const echelle = COLONNES / naturel.width;
        const vue = page.getViewport({scale: echelle});

        const largeur = Math.max(1, Math.round(vue.width));
        const hauteur = Math.max(1, Math.round(vue.height));

        const toile = document.createElement('canvas');
        toile.width = largeur;
        toile.height = hauteur;
        const ctx = toile.getContext('2d', {willReadFrequently: true})!;
        // Fond blanc : un PDF sans fond donnerait des pixels transparents,
        // que l'on prendrait pour du contenu.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, largeur, hauteur);

        await page.render({canvasContext: ctx, viewport: vue}).promise;

        const pixels = ctx.getImageData(0, 0, largeur, hauteur).data;
        const cases = new Uint8Array(largeur * hauteur);

        for (let i = 0, c = 0; i < pixels.length; i += 4, c++) {
            const alpha = pixels[i + 3];
            // Luminance approchée, suffisante pour distinguer blanc et reste.
            const clair = (pixels[i] * 299 + pixels[i + 1] * 587 + pixels[i + 2] * 114) / 1000;
            cases[c] = (alpha > 20 && clair < SEUIL_BLANC) ? 1 : 0;
        }

        return {colonnes: largeur, lignes: hauteur, cases};
    } catch {
        return null;
    }
}

/** La zone demandée est-elle entièrement vide ? */
export function zoneLibre(
    occ: Occupation, x: number, y: number, largeur: number, hauteur: number
): boolean {
    const c1 = Math.max(0, Math.floor((x - AIR) * occ.colonnes));
    const c2 = Math.min(occ.colonnes - 1, Math.ceil((x + largeur + AIR) * occ.colonnes));
    const l1 = Math.max(0, Math.floor((y - AIR) * occ.lignes));
    const l2 = Math.min(occ.lignes - 1, Math.ceil((y + hauteur + AIR) * occ.lignes));

    for (let l = l1; l <= l2; l++) {
        const debut = l * occ.colonnes;
        for (let c = c1; c <= c2; c++) {
            if (occ.cases[debut + c]) return false;
        }
    }
    return true;
}

/**
 * Ordonnée commune à plusieurs cartouches de signature.
 *
 * On part du BAS de la page et on remonte : une signature se cherche en pied
 * de page. Toutes les places doivent tenir à la même hauteur, sinon les
 * cartouches se retrouvent en escalier.
 */
export function ySignature(
    occ: Occupation,
    colonnes: { x: number; largeur: number }[],
    hauteur: number
): number | null {
    const pas = 1 / occ.lignes;
    for (let y = 1 - 0.03 - hauteur; y >= 0.03; y -= pas) {
        if (colonnes.every(c => zoneLibre(occ, c.x, y, c.largeur, hauteur))) {
            return Math.round(y * 1000) / 1000;
        }
    }
    return null;
}

/**
 * Coin libre pour un paraphe.
 *
 * Un paraphe se met en marge, et par convention en bas à droite. On garde cet
 * ordre de préférence, en autorisant un décalage vers l'intérieur de la page
 * quand la marge elle-même est occupée — un pied de page ne doit pas envoyer
 * le paraphe à l'autre bout de la feuille.
 *
 * `occupations` porte plusieurs pages : un paraphe est répliqué, le coin doit
 * donc convenir au plus grand nombre.
 */
export function coinParaphe(
    occupations: Occupation[], largeur: number, hauteur: number
): { x: number; y: number } | null {
    if (!occupations.length) return null;

    const M = 0.03;
    const DEBATTEMENT = 0.22;       // de combien on s'écarte du bord, au plus
    const PAS = 0.01;

    // Ordre de préférence : bas-droit, bas-gauche, haut-droit, haut-gauche.
    const coins = [
        {x: 1 - M - largeur, y: 1 - M - hauteur, versHaut: true},
        {x: M, y: 1 - M - hauteur, versHaut: true},
        {x: 1 - M - largeur, y: M, versHaut: false},
        {x: M, y: M, versHaut: false},
    ];

    let meilleur: { x: number; y: number } | null = null;
    let meilleurScore = 0;

    for (const coin of coins) {
        for (let d = 0; d <= DEBATTEMENT; d += PAS) {
            const y = coin.versHaut ? coin.y - d : coin.y + d;
            if (y < 0.02 || y > 1 - hauteur - 0.02) break;

            const score = occupations.filter(o => zoneLibre(o, coin.x, y, largeur, hauteur)).length;
            if (score > meilleurScore) {
                meilleurScore = score;
                meilleur = {x: coin.x, y: Math.round(y * 1000) / 1000};
            }
            // Libre sur TOUTES les pages : inutile de chercher plus loin.
            if (score === occupations.length) return meilleur;
        }
    }

    return meilleur;
}

/** Échantillon de pages à sonder : inutile d'en rendre 380 pour choisir un coin. */
export function pagesEchantillon(pages: number[], combien = 6): number[] {
    if (pages.length <= combien) return pages;
    const pas = (pages.length - 1) / (combien - 1);
    const pris = new Set<number>();
    for (let i = 0; i < combien; i++) {
        pris.add(pages[Math.round(i * pas)]);
    }
    return [...pris];
}
