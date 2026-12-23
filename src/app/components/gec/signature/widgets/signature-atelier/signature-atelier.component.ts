import {CommonModule} from '@angular/common';
import {
    AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter,
    Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild
} from '@angular/core';
import * as pdfjsLib from 'pdfjs-dist';

import {
    couleurSignataire, DossierSignature, EmplacementSignature,
    LigneSignataire, pagesAParapher,
} from '../../signature-api';

/**
 * Plan de travail : le PDF d'un côté, les places de signature posées dessus.
 *
 * Le même composant sert aux deux moments du parcours, d'où `mode` :
 *  - `placement` — l'émetteur réserve les places à la clôture : il déplace,
 *    redimensionne, ajoute et retire les cadres ;
 *  - `signature` — le signataire voit les mêmes cadres et clique celui qu'il
 *    doit remplir.
 *
 * Dupliquer l'affichage PDF entre les deux écrans aurait voulu dire deux
 * rendus pdfjs, deux gestions du zoom et deux calculs de coordonnées à tenir
 * en accord. Un seul composant, deux modes.
 *
 * ── LES COORDONNÉES ───────────────────────────────────────────────────────
 * Les emplacements sont stockés en **ratios de la page affichée** (0 à 1).
 * pdfjs rend la page rotation comprise : `viewport.width/height` est déjà la
 * taille vue. Ratio × taille du rendu donne donc directement les pixels de
 * l'écran, à n'importe quel zoom, et le PDF produit retombe au même endroit.
 */
@Component({
    selector: 'app-signature-atelier',
    imports: [CommonModule],
    templateUrl: './signature-atelier.component.html',
    styleUrl: './signature-atelier.component.scss',
})
export class SignatureAtelierComponent implements AfterViewInit, OnChanges, OnDestroy {

    /** Octets du PDF à afficher. */
    @Input() source: ArrayBuffer | Uint8Array | null = null;
    @Input() dossier: DossierSignature | null = null;
    @Input() mode: 'placement' | 'signature' = 'placement';
    /**
     * Ligne du circuit correspondant à l'utilisateur, pour mettre ses places
     * en évidence. Les autres restent visibles et **restent cliquables** :
     * tant que le circuit n'est pas en place côté serveur, personne n'est
     * empêché de signer (règle posée pour cette étape du projet).
     */
    @Input() monSignataire = '';

    /**
     * Page à afficher, imposée par l'écran appelant. Sert à conduire la
     * personne qui clôture vers les pages qu'elle doit vérifier.
     */
    @Input() set pageDemandee(numero: number | null) {
        if (!numero || numero === this.page) return;
        this.allerA(numero);
    }

    @Output() dossierModifie = new EventEmitter<void>();
    @Output() placeChoisie = new EventEmitter<EmplacementSignature>();

    @ViewChild('scene') sceneRef!: ElementRef<HTMLDivElement>;
    @ViewChild('toile') toileRef!: ElementRef<HTMLCanvasElement>;

    page = 1;
    totalPages = 0;
    zoom = 1;
    chargement = false;
    erreur = '';

    /** Taille du rendu courant, en pixels : base de tous les calculs de place. */
    largeurRendue = 0;
    hauteurRendue = 0;

    /** Place en cours de manipulation, et nature du geste. */
    private saisie: {
        emplacement: EmplacementSignature;
        geste: 'deplacer' | 'redimensionner';
        departX: number;
        departY: number;
        origineX: number;
        origineY: number;
        origineL: number;
        origineH: number;
    } | null = null;

    private document: any = null;
    private rendUnePage = false;

    constructor(private cdr: ChangeDetectorRef) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/assets/pdfjs/pdf.worker.mjs';
    }

    ngAfterViewInit(): void {
        if (this.source) this.charger();
    }

    ngOnChanges(changements: SimpleChanges): void {
        if (changements['source'] && !changements['source'].firstChange) {
            this.charger();
        }
    }

    ngOnDestroy(): void {
        this.document = null;
    }

    // ── Rendu ─────────────────────────────────────────────────────────────
    private charger(): void {
        if (!this.source) return;
        this.chargement = true;
        this.erreur = '';

        // pdfjs prend possession du tampon qu'on lui passe (il le détache) :
        // sans copie, le même PDF ne pourrait plus être relu ensuite pour y
        // incruster les signatures.
        const copie = new Uint8Array(
            this.source instanceof Uint8Array ? this.source.slice() : new Uint8Array(this.source)
        );

        pdfjsLib.getDocument({data: copie}).promise
            .then((pdf: any) => {
                this.document = pdf;
                this.totalPages = pdf.numPages;
                this.page = Math.min(this.page, this.totalPages) || 1;
                this.rendre();
            })
            .catch(() => {
                this.chargement = false;
                this.erreur = "Ce document n'a pas pu être affiché.";
                this.cdr.detectChanges();
            });
    }

    private rendre(): void {
        if (!this.document || this.rendUnePage) return;
        this.rendUnePage = true;
        this.chargement = true;
        this.cdr.detectChanges();

        this.document.getPage(this.page).then((page: any) => {
            const toile = this.toileRef?.nativeElement;
            const scene = this.sceneRef?.nativeElement;
            if (!toile || !scene) {
                this.rendUnePage = false;
                return;
            }

            // On cale la page sur la largeur disponible, puis le zoom s'applique
            // par-dessus : un document A4 et un A3 s'affichent ainsi pareil.
            const naturel = page.getViewport({scale: 1});
            const dispo = Math.max(240, scene.clientWidth - 24);
            const echelle = (dispo / naturel.width) * this.zoom;
            const viewport = page.getViewport({scale: echelle});

            toile.width = Math.round(viewport.width);
            toile.height = Math.round(viewport.height);
            this.largeurRendue = toile.width;
            this.hauteurRendue = toile.height;

            const ctx = toile.getContext('2d')!;
            page.render({canvasContext: ctx, viewport}).promise.then(() => {
                this.chargement = false;
                this.rendUnePage = false;
                this.cdr.detectChanges();
            });
        }).catch(() => {
            this.chargement = false;
            this.rendUnePage = false;
            this.cdr.detectChanges();
        });
    }

    allerA(numero: number): void {
        const cible = Math.min(Math.max(1, numero), this.totalPages || 1);
        if (cible === this.page) return;
        this.page = cible;
        this.rendre();
    }

    changerZoom(pas: number): void {
        const niveau = Math.min(2.5, Math.max(0.5, Math.round((this.zoom + pas) * 10) / 10));
        if (niveau === this.zoom) return;
        this.zoom = niveau;
        this.rendre();
    }

    // ── Places visibles sur la page courante ──────────────────────────────
    /** Vrai si la page affichée fait partie de celles à parapher. */
    get pageParaphee(): boolean {
        if (!this.dossier?.avecParaphe) return false;
        return pagesAParapher(this.dossier).indexOf(this.page) >= 0;
    }

    /**
     * Les cadres à peindre par-dessus la page.
     *
     * Les signatures sont attachées à une page précise ; les paraphes sont un
     * gabarit unique que l'on montre sur **chaque** page concernée — poser
     * 380 cadres à la main n'aurait aucun sens.
     */
    get placesVisibles(): EmplacementSignature[] {
        if (!this.dossier) return [];
        const signatures = this.dossier.emplacements
            .filter(e => e.type === 'SIGNATURE' && e.page === this.page);
        const paraphes = this.pageParaphee
            ? this.dossier.emplacements.filter(e => e.type === 'PARAPHE')
            : [];
        return [...signatures, ...paraphes];
    }

    signataireDe(emplacement: EmplacementSignature): LigneSignataire | null {
        return this.dossier?.signataires.find(s => s.id === emplacement.signataire) || null;
    }

    couleurDe(emplacement: EmplacementSignature): string {
        const qui = this.signataireDe(emplacement);
        return couleurSignataire(qui?.rang || 1);
    }

    /**
     * Déjà remplie ? Une place signée ne se déplace plus et ne se reclique pas.
     *
     * Le **statut** compte autant que le tracé : le dossier écrit dans le PDF
     * est allégé des tracés (ils sont déjà dessinés dans la page). En
     * rouvrant le document, s'en tenir à `trace` rendrait une place signée
     * à nouveau cliquable, et son étiquette viendrait se poser par-dessus la
     * signature incrustée.
     */
    remplie(emplacement: EmplacementSignature): boolean {
        const qui = this.signataireDe(emplacement);
        if (!qui) return false;
        if (qui.statut === 'SIGNE') return true;
        return emplacement.type === 'PARAPHE'
            ? !!(qui.traceParaphe || qui.trace) || qui.statut === 'PARAPHE'
            : !!qui.trace;
    }

    /**
     * Place remplie dont le tracé n'est plus en mémoire : il est incrusté dans
     * la page, sous le cadre. Le cadre doit alors s'effacer devant lui.
     */
    incrustee(emplacement: EmplacementSignature): boolean {
        return this.remplie(emplacement) && !this.traceDe(emplacement);
    }

    aMoi(emplacement: EmplacementSignature): boolean {
        return !!this.monSignataire && emplacement.signataire === this.monSignataire;
    }

    /**
     * Les cadres sont posés en POURCENTAGE de la feuille, jamais en pixels.
     *
     * La toile est rendue à la résolution de la page, mais la feuille peut
     * être rétrécie par la CSS pour tenir dans la fenêtre : des pixels
     * calculés sur la taille du rendu décaleraient alors toutes les places.
     */
    styleDe(emplacement: EmplacementSignature): Record<string, string> {
        return {
            left: (emplacement.x * 100) + '%',
            top: (emplacement.y * 100) + '%',
            width: (emplacement.largeur * 100) + '%',
            height: (emplacement.hauteur * 100) + '%',
            'border-color': this.couleurDe(emplacement),
        };
    }

    traceDe(emplacement: EmplacementSignature): string {
        const qui = this.signataireDe(emplacement);
        if (!qui) return '';
        return emplacement.type === 'PARAPHE' ? (qui.traceParaphe || qui.trace) : qui.trace;
    }

    libelleDe(emplacement: EmplacementSignature): string {
        const qui = this.signataireDe(emplacement);
        if (!qui) return '—';
        return emplacement.type === 'PARAPHE' ? 'Paraphe ' + qui.nom : qui.nom;
    }

    // ── Manipulation des cadres ───────────────────────────────────────────
    surClic(emplacement: EmplacementSignature): void {
        if (this.mode !== 'signature') return;
        if (this.remplie(emplacement)) return;
        this.placeChoisie.emit(emplacement);
    }

    commencerGeste(
        evenement: PointerEvent, emplacement: EmplacementSignature,
        geste: 'deplacer' | 'redimensionner'
    ): void {
        if (this.mode !== 'placement') return;
        // Une place déjà remplie ne bouge plus : son tracé est incrusté dans
        // le PDF, et le déplacer laisserait l'image derrière lui.
        if (this.remplie(emplacement)) return;
        evenement.preventDefault();
        evenement.stopPropagation();

        (evenement.target as HTMLElement).setPointerCapture?.(evenement.pointerId);
        this.saisie = {
            emplacement, geste,
            departX: evenement.clientX,
            departY: evenement.clientY,
            origineX: emplacement.x,
            origineY: emplacement.y,
            origineL: emplacement.largeur,
            origineH: emplacement.hauteur,
        };
    }

    poursuivreGeste(evenement: PointerEvent): void {
        if (!this.saisie) return;

        // Taille RÉELLEMENT affichée de la feuille : elle diffère de celle du
        // rendu dès que la CSS la rétrécit pour la faire tenir à l'écran.
        const feuille = this.toileRef?.nativeElement;
        const largeur = feuille?.clientWidth || this.largeurRendue;
        const hauteur = feuille?.clientHeight || this.hauteurRendue;
        if (!largeur || !hauteur) return;

        evenement.preventDefault();

        const dx = (evenement.clientX - this.saisie.departX) / largeur;
        const dy = (evenement.clientY - this.saisie.departY) / hauteur;
        const e = this.saisie.emplacement;

        if (this.saisie.geste === 'deplacer') {
            // On borne au cadre de la page : une place sortie de la feuille ne
            // serait jamais dessinée dans le PDF produit.
            e.x = Math.min(Math.max(0, this.saisie.origineX + dx), 1 - e.largeur);
            e.y = Math.min(Math.max(0, this.saisie.origineY + dy), 1 - e.hauteur);
        } else {
            e.largeur = Math.min(Math.max(0.05, this.saisie.origineL + dx), 1 - e.x);
            e.hauteur = Math.min(Math.max(0.02, this.saisie.origineH + dy), 1 - e.y);
        }
    }

    terminerGeste(): void {
        if (!this.saisie) return;
        this.saisie = null;
        this.dossierModifie.emit();
    }
}
